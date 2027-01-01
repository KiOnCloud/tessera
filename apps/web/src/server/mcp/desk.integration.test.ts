import { createTestStorage } from "tessera:test-db";
import { problemsWith } from "@tessera/core/json-schema";
import { describe, expect, test } from "vitest";
import { pictureOf } from "../../../test/picture";
import {
  addMember,
  createProjectFixture,
  later,
  now,
  withoutAi,
} from "../../../test/project-fixture";
import { proofread, replay } from "../ai/recorded-claude";
import { type Caller, identifyCaller, type KeyCaller, type PersonCaller } from "../api-auth";
import { KEY_SCOPES, type KeyScope } from "../authz";
import type { Db } from "../platform";
import type { FileStorage } from "../platform/storage";
import { createApiKey } from "../repo/api-keys";
import { findMembership } from "../repo/members";
import { createProject, type Project } from "../repo/projects";
import { addScreenshot } from "../repo/screenshots";
import { createKey } from "../repo/strings";
import { openDesk, standingAlone } from "./desk";
import type { ToolAnswer } from "./protocol";
import { TOOLS } from "./tools";

const origin = "https://tessera.example";
type Args = Record<string, unknown>;

const saidIn = ({ content: [first] }: ToolAnswer) =>
  first?.type === "text" ? first.text : undefined;

const unused = () => Promise.reject(new Error("no file is expected"));
const nowhere: FileStorage = { put: unused, get: unused, remove: unused, removeUnder: unused };

function deskOf(
  db: Db,
  caller: Caller,
  at = now,
  changed: string[] = [],
  claude: Pick<Parameters<typeof openDesk>[0], "ai" | "fetch"> = { ai: withoutAi },
  storage = nowhere,
) {
  const desk = openDesk(
    {
      db,
      storage,
      origin,
      emailOrigin: null,
      ...claude,
      clock: () => at,
      afterChange: (action) => changed.push(action),
    },
    caller,
  );
  const call = async (name: string, args: Args = {}) => {
    const answer = await desk.call(name, args);
    if (answer === null) throw new Error(`${name} is not offered`);
    return answer;
  };
  const ask = async (name: string, args: Args = {}): Promise<Args> => {
    const answer = await call(name, args);
    const { isError, content, structuredContent } = answer;
    if (isError === true) throw new Error(saidIn(answer));
    const output = TOOLS.find((tool) => tool.name === name)?.output;
    expect(output && problemsWith(structuredContent, output.json, output.names)).toEqual([]);
    expect(content[0]).toEqual({ type: "text", text: JSON.stringify(structuredContent) });
    return structuredContent as Args;
  };
  return { desk, call, ask, names: desk.tools.map(({ name }) => name) };
}

const keyOf = (project: Project, scopes: readonly KeyScope[]): KeyCaller => ({
  kind: "key",
  id: "k",
  name: "Agent",
  scopes,
  project,
});

async function personOf(
  db: Db,
  project: Project,
  as: Parameters<typeof addMember>[3],
  scopes: readonly KeyScope[] = KEY_SCOPES,
): Promise<PersonCaller> {
  const userId = await addMember(db, project, "Dao", as);
  const membership = await findMembership(db, userId, project.workspaceId);
  if (membership === null) throw new Error("no membership");
  return { kind: "person", id: "c", name: "Helper", scopes, userId, membership };
}

const commentsIn = ({ notifications }: Args): unknown[] =>
  Array.isArray(notifications) ? notifications.map(({ comment }) => comment) : [];

async function withStrings() {
  const fixture = await createProjectFixture();
  const { db, project } = fixture;
  const changed: string[] = [];
  const all = deskOf(db, keyOf(project, KEY_SCOPES), now, changed);
  await all.ask("add_strings", {
    strings: [
      { key: "cart.empty", sourceText: "Your cart is empty", tags: ["cart"] },
      { key: "home.greeting", sourceText: "Hello, {{name}}", context: "Top of the page" },
    ],
  });
  return { ...fixture, ...all, changed };
}

const READ = [
  "list_projects",
  "get_project",
  "list_strings",
  "get_string",
  "list_screenshots",
  "get_screenshot",
  "get_history",
  "list_tags",
  "list_findings",
  "list_glossary",
  "search_memory",
  "list_comments",
  "list_operations",
  "list_trash",
  "list_publications",
  "list_versions",
  "export_file",
];

describe("the tools a caller is offered", () => {
  test("follow its scopes, and an API key has no inbox", async () => {
    const { db, project } = await createProjectFixture();
    const offered = (scopes: readonly KeyScope[]) => deskOf(db, keyOf(project, scopes)).names;

    expect(offered(["read"])).toEqual(READ);
    expect(offered(["translate"])).toContain("set_translations");
    for (const name of ["add_strings", "delete_strings", "save_term", "purge_trash"]) {
      expect(offered(["translate"])).not.toContain(name);
      expect(offered(["write"])).toContain(name);
    }
    for (const scopes of [["read"], ["write"], ["translate"], KEY_SCOPES] as const) {
      expect(offered(scopes)).not.toContain("list_notifications");
    }
    const person = await personOf(db, project, { role: "owner" });
    expect(deskOf(db, person).names).toEqual(TOOLS.map(({ name }) => name));
  });

  test("a tool that is not offered cannot be called either", async () => {
    const { db, project } = await createProjectFixture();
    const { desk } = deskOf(db, keyOf(project, ["read"]));

    for (const { name } of TOOLS.filter((tool) => !READ.includes(tool.name))) {
      expect(await desk.call(name, {})).toBeNull();
    }
  });

  test("say what they do, in a schema that needs nothing from outside", () => {
    for (const { name, input, output, description } of TOOLS) {
      expect(name).toMatch(/^[a-z_]{3,40}$/);
      expect(description.length).toBeGreaterThan(30);
      for (const schema of [standingAlone(input), standingAlone(output)]) {
        expect(schema).toMatchObject({ type: "object" });
        const text = JSON.stringify(schema);
        expect(text).not.toContain("#/components/");
        const named = [...text.matchAll(/"#\/\$defs\/(\w+)"/g)].map(([, part]) => part);
        const { $defs = {} } = schema as { $defs?: object };
        expect(Object.keys($defs).sort()).toEqual([...new Set(named)].sort());
      }
    }
  });

  test("mark themselves truthfully: only reading tools are read-only, and those that delete or cost money ask first", async () => {
    const { db, project } = await createProjectFixture();
    const { desk } = deskOf(db, await personOf(db, project, { role: "owner" }));
    const marks = Object.fromEntries(
      desk.tools.map(({ name, annotations }) => [name, annotations as Args]),
    );

    for (const { name, effect, input } of TOOLS) {
      expect(marks[name]?.readOnlyHint).toBe(effect === "read");
      const asksFirst = Object.hasOwn(input.json.properties ?? {}, "confirm");
      expect(asksFirst).toBe(["delete", "spend", "publish"].includes(effect));
    }
  });
});

test("proofreading says how much it would read, and reads after a confirmation", async () => {
  const { db, project, ask } = await withStrings();
  await ask("set_translations", {
    translations: [{ key: "cart.empty", lang: "vi", text: "Giỏ hangf trống", status: "review" }],
  });
  const { fetch, calls } = replay([
    proofread([{ n: 1, wrong: "hangf", right: "hàng", kind: "spelling", why: "Typing" }]),
  ]);
  const ai = { ...withoutAi, apiKey: "recorded-key", baseUrl: "https://claude.test" };
  const reader = deskOf(db, keyOf(project, KEY_SCOPES), now, [], { ai, fetch });

  expect(await reader.ask("proofread")).toMatchObject({ done: false, result: { left: 1 } });
  expect(calls).toHaveLength(0);
  expect(await reader.ask("proofread", { confirm: true })).toEqual({
    done: true,
    result: { read: 1, mistakes: 1, notRead: 0, left: 0 },
  });
  expect(await reader.ask("list_findings")).toMatchObject({ findings: [{ check: "spelling" }] });
});

describe("what a person may do through an agent", () => {
  const write = { key: "cart.empty", text: "Giỏ trống", status: "review" };

  test("is what they may do themselves: a translator writes only their language and adds no key", async () => {
    const { db, project } = await withStrings();
    const translator = await personOf(db, project, { role: "translator", languages: ["vi"] });
    const { ask, call } = deskOf(db, translator);

    expect(
      await ask("set_translations", {
        translations: [
          { ...write, lang: "vi" },
          { ...write, lang: "ja" },
        ],
      }),
    ).toMatchObject({
      results: [
        { ok: true, lang: "vi", status: "review" },
        { ok: false, error: expect.stringContaining("ja") },
      ],
    });
    for (const [name, args] of [
      ["add_strings", { strings: [{ key: "a", sourceText: "A" }] }],
      ["delete_strings", { strings: [{ key: "cart.empty" }], confirm: true }],
      ["change_many", { action: "delete", filter: {}, confirm: true }],
      ["purge_trash", { keyIds: ["x"], confirm: true }],
      ["list_trash", {}],
    ] as const) {
      expect(await call(name, args)).toMatchObject({ isError: true });
    }
    expect(await ask("list_strings")).toMatchObject({
      keys: [{ key: "cart.empty" }, { key: "home.greeting" }],
    });
  });

  test("a person who may only look changes nothing, whatever the connection allows", async () => {
    const { db, project } = await withStrings();
    const viewer = await personOf(db, project, { role: "translator", permission: "view" });
    const { ask, call } = deskOf(db, viewer);

    expect(
      await call("set_translations", { translations: [{ ...write, lang: "vi" }] }),
    ).toMatchObject({ isError: true });
    expect(await ask("write_comment", { key: "cart.empty", text: "?" })).toMatchObject({
      thread: { open: true },
    });
    expect(await ask("get_string", { key: "cart.empty" })).toMatchObject({ translations: {} });
  });

  test("a project they cannot open looks as if it did not exist", async () => {
    const { db, project } = await withStrings();
    const hidden = await createProject(
      db,
      {
        workspaceId: project.workspaceId,
        name: "Hidden",
        sourceLang: "en",
        fileFormat: "json-flat",
        languages: ["vi"],
      },
      now,
    );
    const viewer = await personOf(db, project, { role: "translator", permission: "view" });
    const { ask, call } = deskOf(db, viewer);

    expect(await ask("list_projects")).toMatchObject({ projects: [{ slug: project.slug }] });
    const answers = await Promise.all(
      [hidden.slug, "no-such-project"].map((ref) => call("get_project", { project: ref })),
    );
    expect(answers[0]).toMatchObject({ isError: true });
    expect(answers[0]).toEqual(answers[1]);
  });

  test("has to say which project when there are several", async () => {
    const { db, project } = await withStrings();
    const owner = await personOf(db, project, { role: "owner" });
    await createProject(
      db,
      {
        workspaceId: project.workspaceId,
        name: "Second",
        sourceLang: "en",
        fileFormat: "json-flat",
        languages: ["vi"],
      },
      now,
    );
    const { ask, call } = deskOf(db, owner);

    expect(saidIn(await call("list_strings"))).toMatch(/^Say which project: .*second/);
    expect(await ask("list_strings", { project: "second" })).toEqual({
      keys: [],
      nextCursor: null,
    });
  });
});

describe("tools that delete or change much", () => {
  test("do nothing until they are confirmed", async () => {
    const { ask, changed } = await withStrings();
    changed.length = 0;
    const strings = [{ key: "cart.empty" }];

    expect(await ask("delete_strings", { strings })).toMatchObject({
      done: false,
      result: { dryRun: true, changed: 1 },
    });
    expect(await ask("list_trash")).toMatchObject({ total: 0 });
    expect(await ask("delete_strings", { strings, confirm: true })).toMatchObject({
      done: true,
      result: { changed: 1 },
    });
    const trash = (await ask("list_trash")) as { keys: { id: string }[] };
    const keyIds = trash.keys.map(({ id }) => id);
    expect(keyIds).toHaveLength(1);
    expect(await ask("purge_trash", { keyIds })).toEqual({ done: false, result: { purged: 1 } });
    expect(await ask("restore_strings", { keyIds })).toMatchObject({ restored: 1 });
    await ask("delete_strings", { strings, confirm: true });
    expect(await ask("purge_trash", { keyIds, confirm: true })).toEqual({
      done: true,
      result: { purged: 1 },
    });
    expect(await ask("list_trash")).toMatchObject({ total: 0 });
  });

  test("a change to many strings is shown, done, listed and taken back", async () => {
    const { ask } = await withStrings();
    const tagging = { action: "tag", tags: ["launch"], filter: {} };

    expect(await ask("change_many", tagging)).toMatchObject({
      done: false,
      result: { changed: 2 },
    });
    expect(await ask("list_tags")).toMatchObject({ tags: [{ tag: "cart" }] });
    const { result } = (await ask("change_many", { ...tagging, confirm: true })) as {
      result: { operation: string };
    };
    expect(await ask("list_strings", { tags: ["launch"] })).toMatchObject({
      keys: [{ key: "cart.empty" }, { key: "home.greeting" }],
    });
    expect(await ask("list_operations")).toMatchObject({
      operations: [{ id: result.operation }],
    });
    await ask("undo_change", { operation: result.operation });
    expect(await ask("list_strings", { tags: ["launch"] })).toMatchObject({ keys: [] });
  });

  test("a key that may translate cannot delete through a change to many strings", async () => {
    const { db, project } = await withStrings();
    const { call } = deskOf(db, keyOf(project, ["read", "translate"]));
    const args = { action: "delete", filter: {}, confirm: true };

    expect(await call("change_many", args)).toMatchObject({ isError: true });
  });

  test("a file is compared first and imported when confirmed", async () => {
    const { ask, call } = await withStrings();
    const file = {
      kind: "translation",
      filename: "vi.json",
      lang: "vi",
      status: "approved",
      text: '{"cart.empty":"Giỏ trống"}',
    };

    expect(await ask("import_file", file)).toMatchObject({ done: false, result: { dryRun: true } });
    expect(await ask("get_string", { key: "cart.empty" })).toMatchObject({ translations: {} });
    expect(await ask("import_file", { ...file, confirm: true })).toMatchObject({ done: true });
    expect(await ask("export_file", { lang: "vi", approvedOnly: true })).toEqual({
      filename: "vi.json",
      text: '{\n  "cart.empty": "Giỏ trống"\n}\n',
      leftOut: 0,
    });
    expect(saidIn(await call("export_file", { lang: "vi", format: "xlsx" }))).toContain("not text");
  });
});

test("an agent reads, writes, checks, comments and keeps the glossary of a project", async () => {
  const { ask, changed } = await withStrings();

  expect(await ask("get_project")).toMatchObject({ project: { slug: "demo" }, keys: 2 });
  expect(
    await ask("update_string", { key: "cart.empty", sourceText: "Nothing here", maxLength: 40 }),
  ).toMatchObject({ key: { sourceText: "Nothing here", maxLength: 40, tags: ["cart"] } });
  const greet = { key: "home.greeting", lang: "vi", status: "review" };
  await ask("set_translations", { translations: [{ ...greet, text: "Chào" }] });
  await ask("set_translations", { translations: [{ ...greet, text: "Xin chào {{name}} !" }] });
  expect(await ask("get_history", { key: "home.greeting", lang: "vi" })).toMatchObject({
    entries: [{ text: "Xin chào {{name}} !" }, { text: "Chào" }],
  });
  const { findings } = (await ask("list_findings", { lang: "vi" })) as {
    findings: { key: string; check: string; detail: string }[];
  };
  const [finding] = findings;
  expect(finding?.key).toBe("home.greeting");
  const ignore = {
    key: "home.greeting",
    lang: "vi",
    check: finding?.check,
    detail: finding?.detail,
  };
  expect(await ask("ignore_finding", { ...ignore, ignored: true })).toEqual({ ignored: true });
  await ask("search_memory", { key: "home.greeting", lang: "vi" });

  const term = (await ask("save_term", {
    term: "cart",
    kind: "translate",
    translations: { vi: "giỏ" },
  })) as { id: string };
  await ask("save_term", { id: term.id, term: "Cart", kind: "keep" });
  expect(await ask("list_glossary")).toMatchObject({ terms: [{ term: "Cart", kind: "keep" }] });
  expect(await ask("delete_term", { id: term.id })).toMatchObject({ done: false });
  expect(await ask("delete_term", { id: term.id, confirm: true })).toMatchObject({ done: true });
  expect(await ask("list_glossary")).toEqual({ terms: [] });

  const { thread } = (await ask("write_comment", { key: "cart.empty", text: "Which cart?" })) as {
    thread: { id: string };
  };
  await ask("write_comment", { thread: thread.id, text: "The shop's" });
  expect(await ask("close_thread", { thread: thread.id, open: false })).toMatchObject({
    open: false,
    comments: [{ author: { kind: "key", name: "Agent" } }, { text: "The shop's" }],
  });
  expect(await ask("list_comments")).toMatchObject({ threads: [] });
  expect(changed).toContain("translation.save");
  expect(changed).not.toContain("string.list");
});

test("an agent sees the picture of a screenshot, and only those of its project", async () => {
  const { db, project, actorId } = await createProjectFixture();
  const storage = await createTestStorage();
  const { id: keyId } = await createKey(
    db,
    project,
    { name: "pay", sourceText: "Pay" },
    actorId,
    now,
  );
  const picture = pictureOf();
  const added = await addScreenshot({ db, storage }, project, keyId, picture, { actorId, now });
  const { ask, call } = deskOf(db, keyOf(project, ["read"]), now, [], undefined, storage);

  expect(await ask("list_screenshots", { key: "pay" })).toEqual({ screenshots: [added] });
  expect(await ask("get_screenshot", { id: added.id })).toEqual(added);
  expect((await call("get_screenshot", { id: added.id })).content[1]).toEqual({
    type: "image",
    data: Buffer.from(picture.bytes).toString("base64"),
    mimeType: "image/png",
  });
  const other = await createProject(
    db,
    {
      workspaceId: project.workspaceId,
      name: "B",
      sourceLang: "en",
      fileFormat: "json-flat",
      languages: ["vi"],
    },
    now,
  );
  const elsewhere = deskOf(db, keyOf(other, ["read"]), now, [], undefined, storage);
  expect(await elsewhere.call("get_screenshot", { id: added.id })).toMatchObject({ isError: true });
});

test("a person's agent reads their inbox and marks it as read", async () => {
  const { db, project, ask } = await withStrings();
  const dao = await personOf(db, project, { role: "developer" });
  await ask("write_comment", { key: "cart.empty", text: "Which cart?" });
  const mine = deskOf(db, dao, later);

  expect(await mine.ask("list_notifications")).toMatchObject({
    notifications: [{ key: "cart.empty", text: "Which cart?", read: false }],
  });
  await mine.ask("mark_notifications_read", { upTo: later.toISOString() });
  expect(await mine.ask("list_notifications")).toMatchObject({ notifications: [{ read: true }] });
  expect(await mine.ask("list_notifications", { unread: true })).toEqual({
    more: false,
    notifications: [],
  });
});

test("an inbox with more than fits says so, and marking what it showed leaves the rest unread", async () => {
  const { db, project, ask } = await withStrings();
  const dao = await personOf(db, project, { role: "developer" });
  for (let count = 0; count < 31; count++) {
    await ask("write_comment", { key: "cart.empty", text: `Question ${count}` });
  }
  const mine = deskOf(db, dao, later);
  const unread = async () => {
    const inbox = await mine.ask("list_notifications", { unread: true });
    return { more: inbox.more, comments: commentsIn(inbox) };
  };

  const shown = await unread();
  expect(shown).toMatchObject({ more: true, comments: { length: 30 } });
  await mine.ask("mark_notifications_read", { comments: shown.comments });
  expect(await unread()).toMatchObject({ more: false, comments: { length: 1 } });
});

describe("arguments that do not fit", () => {
  test("come back as an error the agent can act on", async () => {
    const { call, ask } = await withStrings();
    const said = async (name: string, args: Args) => {
      const answer = await call(name, args);
      expect(answer.isError).toBe(true);
      return saidIn(answer);
    };

    expect(await said("get_string", {})).toContain("key");
    expect(await said("get_string", { key: "nothing" })).toBeTruthy();
    expect(await said("list_strings", { status: "lost" })).toContain("status");
    expect(await said("add_strings", { strings: [] })).toContain("strings");
    expect(await said("list_strings", { surprise: 1 })).toContain("surprise");
    expect(await ask("list_strings", { search: null, tags: null })).toHaveProperty("keys");
    expect(await ask("update_string", { key: "home.greeting", context: null })).toMatchObject({
      key: { context: null },
    });
  });

  test("one wrong string does not stop the others", async () => {
    const { ask } = await withStrings();

    expect(
      await ask("add_strings", {
        strings: [
          { key: "cart.empty", sourceText: "Again" },
          { key: "cart.full", sourceText: "Full" },
        ],
      }),
    ).toMatchObject({ results: [{ ok: false }, { key: "cart.full", ok: true }] });
  });
});

test("a real API key opens the desk", async () => {
  const { db, project } = await withStrings();
  const { secret } = await createApiKey(
    db,
    project,
    { name: "Agent", scopes: ["read"] },
    { id: "d", name: "D" },
    now,
  );
  const headers = new Headers({ authorization: `Bearer ${secret}` });
  const caller = await identifyCaller(db, headers, now, "agent");

  expect(await deskOf(db, caller).ask("list_projects")).toMatchObject({
    projects: [{ slug: project.slug }],
  });
});
