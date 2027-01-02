import { stat } from "node:fs/promises";
import { join } from "node:path";
import { agentPrompt } from "@tessera/core/agent-prompt";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { type StandIn, startStandIn } from "../../test/stand-in-server";
import { makeWorkspace, type Workspace } from "../../test/workspace";

const SAVED = join(".config", "tessera", "logins.json");
const HAS_FILE_MODES = process.platform !== "win32";
let server: StandIn;
let workspace: Workspace;

beforeEach(async () => {
  server = await startStandIn();
  workspace = await makeWorkspace();
  await workspace.configure({ url: server.url });
});

afterEach(async () => {
  await server.close();
  await workspace.remove();
});

const approve = () => server.logins.push({ status: "approved", token: server.key });
const paths = () => server.requests.map(({ path }) => path);
const savedLogins = async () =>
  JSON.parse((await workspace.readHome(SAVED)) ?? "{}") as Record<string, string>;

describe("tessera login", () => {
  test("shows the page and the code, waits, and then works without an API key", async () => {
    server.logins.push({ status: "pending" });
    approve();
    const waits: number[] = [];

    const answer = await workspace.tessera(["login"], {}, async (milliseconds) => {
      waits.push(milliseconds);
    });

    expect(answer).toMatchObject({ code: 0, err: "" });
    expect(answer.out).toContain("https://tessera.example/device?code=BCDF-GHJK");
    expect(answer.out).toContain("BCDF-GHJK. Waiting");
    expect(answer.out).not.toContain(server.key);
    expect(waits).toEqual([5000, 5000]);
    expect(server.requests[0]).toMatchObject({
      path: "/api/v1/login/start",
      authorization: undefined,
      body: { name: "tessera on laptop" },
    });
    expect((await workspace.tessera(["status"])).code).toBe(0);
  });

  test("keeps one login for each server", async () => {
    await workspace.writeHome(SAVED, '{"https://other.example":"tsp_other"}');
    approve();

    await workspace.tessera(["login"]);

    expect(await savedLogins()).toEqual({
      "https://other.example": "tsp_other",
      [server.url]: server.key,
    });
  });

  test.runIf(HAS_FILE_MODES)("keeps the login where only its owner can read it", async () => {
    await workspace.writeHome(SAVED, '{"https://other.example":"tsp_other"}');
    approve();

    await workspace.tessera(["login"]);

    expect((await stat(join(workspace.home, SAVED))).mode & 0o777).toBe(0o600);
  });

  test("works outside a repository when the server is named", async () => {
    const elsewhere = await makeWorkspace();
    approve();

    expect((await elsewhere.tessera(["login", "--url", `${server.url}/`])).code).toBe(0);
    await elsewhere.remove();
  });

  test("ends the login it replaces", async () => {
    await workspace.writeHome(SAVED, JSON.stringify({ [server.url]: "tsp_before" }));
    approve();

    await workspace.tessera(["login"]);

    expect(server.requests.at(-1)).toMatchObject({
      path: "/api/v1/login/end",
      authorization: "Bearer tsp_before",
    });
    expect((await savedLogins())[server.url]).toBe(server.key);
  });

  test("says when the person denied, or did not decide in time", async () => {
    server.logins.push({ status: "denied" });
    expect(await workspace.tessera(["login"])).toMatchObject({
      code: 1,
      err: "error: The login was denied.",
    });

    const late = await workspace.tessera(["login"]);

    expect(late).toMatchObject({
      code: 1,
      err: "error: The login was not approved in time. Run tessera login again.",
    });
    expect(await workspace.readHome(SAVED)).toBeNull();
  });

  test("an API key in the environment goes before the login", async () => {
    approve();
    await workspace.tessera(["login"]);

    await workspace.tessera(["status"], { TESSERA_API_KEY: "tsr_other" });

    expect(server.requests.at(-1)?.authorization).toBe("Bearer tsr_other");
  });

  test("a login that ended says to log in again", async () => {
    await workspace.writeHome(SAVED, JSON.stringify({ [server.url]: "tsp_old" }));

    expect((await workspace.tessera(["status"])).err).toContain("Run tessera login again.");
  });

  test("a file that somebody broke says what to do", async () => {
    await workspace.writeHome(SAVED, "{");

    expect((await workspace.tessera(["status"])).err).toContain("is not valid JSON. Delete it");
  });
});

describe("tessera logout", () => {
  test("ends the login on the server and forgets it", async () => {
    approve();
    await workspace.tessera(["login"]);

    const answer = await workspace.tessera(["logout"]);

    expect(answer).toMatchObject({ code: 0, out: `Logged out of ${server.url}.` });
    expect(paths().at(-1)).toBe("/api/v1/login/end");
    expect(await savedLogins()).toEqual({});
    expect((await workspace.tessera(["logout"])).out).toBe(
      `You are not logged in to ${server.url}.`,
    );
  });

  test("forgets a login that the server has ended already", async () => {
    await workspace.writeHome(SAVED, JSON.stringify({ [server.url]: "tsp_old" }));

    expect((await workspace.tessera(["logout"])).code).toBe(0);
    expect(await savedLogins()).toEqual({});
  });
});

describe("tessera inbox", () => {
  const notification = {
    project: "demo",
    thread: "t1",
    comment: "c1",
    kind: "mention",
    key: "cart.empty",
    namespace: "default",
    lang: "vi",
    author: { kind: "person" },
    text: "@you is this right?",
    createdAt: "2026-03-01T09:00:00.000Z",
    read: false,
  } as const;
  const env = () => ({ TESSERA_API_KEY: server.key });

  test("shows what is new, and everything when asked", async () => {
    server.notifications.push(notification, { ...notification, comment: "c2", read: true });

    const fresh = await workspace.tessera(["inbox"], env());
    const all = await workspace.tessera(["inbox", "--all"], env());

    expect(fresh.out).toBe(
      [
        "* demo: cart.empty (vi)",
        "  2026-03-01  someone mentions you: @you is this right?",
        "  thread t1",
      ].join("\n"),
    );
    expect(all.out.match(/thread t1/g)).toHaveLength(2);
    expect(paths()).not.toContain("/api/v1/inbox/read");
  });

  test("marks as read what it showed", async () => {
    server.notifications.push(notification, { ...notification, comment: "c2", read: true });

    await workspace.tessera(["inbox", "--all", "--read"], env());

    expect(server.requests.at(-1)).toMatchObject({
      path: "/api/v1/inbox/read",
      body: { comments: [notification.comment] },
    });
  });

  test("says when there is nothing", async () => {
    expect((await workspace.tessera(["inbox"], env())).out).toBe("Nothing new.");
    expect((await workspace.tessera(["inbox", "--all"], env())).out).toBe("Your inbox is empty.");
  });
});

test("the prompt for an AI agent names only commands and options that exist", async () => {
  const project = { name: "Demo", slug: "demo", sourceLang: "en", languages: ["vi"] };
  const prompt = agentPrompt(server.url, project);
  const lines = [...prompt.matchAll(/^ {3}tessera (.+)$/gm)].map(([, command = ""]) => command);
  await workspace.write("en.json", '{"a":"A"}');
  approve();

  expect(lines.length).toBeGreaterThanOrEqual(5);
  for (const line of lines) {
    const args = line.replace("<file>", "en.json --force").split(" ");
    expect(await workspace.tessera(args)).toMatchObject({ code: 0 });
  }
});
