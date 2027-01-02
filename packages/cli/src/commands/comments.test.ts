import type { ApiThread } from "@tessera/core/api";
import { afterEach, beforeEach, expect, test } from "vitest";
import { type StandIn, startStandIn } from "../../test/stand-in-server";
import { makeWorkspace, type Workspace } from "../../test/workspace";

const asked: ApiThread = {
  id: "t1",
  key: "cart.pay",
  namespace: "default",
  lang: "vi",
  open: true,
  comments: [
    {
      id: "c1",
      author: { kind: "person" },
      text: "Is this a button?\nOr a title?",
      createdAt: "2026-03-01T09:00:00.000Z",
      editedAt: null,
    },
  ],
};

let server: StandIn;
let workspace: Workspace;

const comments = (...options: string[]) =>
  workspace.tessera(["comments", ...options], { TESSERA_API_KEY: server.key });

beforeEach(async () => {
  server = await startStandIn();
  workspace = await makeWorkspace();
  await workspace.configure({ url: server.url });
  server.threads = [
    structuredClone(asked),
    { ...structuredClone(asked), id: "t2", lang: null, namespace: "admin", open: false },
  ];
});

afterEach(async () => {
  await server.close();
  await workspace.remove();
});

test("comments lists the open threads, and every page of them with --all", async () => {
  const open = await comments();
  expect(open.code).toBe(0);
  expect(open.out.split("\n")).toEqual([
    "cart.pay (vi)",
    "  thread t1",
    "  2026-03-01  someone: Is this a button?",
    "                       Or a title?",
  ]);
  expect((await comments("--all")).out).toContain("cart.pay (whole string), closed");
  expect((await comments("--lang", "ja")).out).toBe("No open comments.");
});

test("a thread is started, answered, closed and opened again", async () => {
  const added = await comments("add", "home.title", "--lang", "vi", "Which", "page?");
  expect(added).toMatchObject({ code: 0, out: "Commented on home.title (vi), thread t3." });
  expect(server.requests.at(-1)?.body).toEqual({
    key: "home.title",
    lang: "vi",
    text: "Which page?",
  });
  expect((await comments("answer", "t1", "A button")).out).toBe("Answered on cart.pay (vi).");
  expect((await comments("close", "t1")).out).toBe("Closed the thread on cart.pay (vi).");
  expect(server.threads[0]?.open).toBe(false);
  expect((await comments("reopen", "t1")).out).toBe("Opened the thread on cart.pay (vi).");
  const gone = await comments("close", "t9");
  expect(gone).toMatchObject({ code: 1 });
  expect(gone.err).toContain("This comment does not exist");
});

test("a command that misses the key, the thread or the text is a usage error", async () => {
  for (const line of [["add"], ["add", "home.title"], ["answer", "t1"], ["close"], ["whisper"]]) {
    expect((await comments(...line)).code).toBe(2);
  }
  expect(server.requests).toEqual([]);
});
