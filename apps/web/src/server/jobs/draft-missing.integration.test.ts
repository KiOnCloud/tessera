import { createTestStorage } from "tessera:test-db";
import { expect, test } from "vitest";
import { sellPlans } from "../../../test/billing-fixture";
import { createProjectFixture, nothingLeaves, now } from "../../../test/project-fixture";
import { type Recorded, refused, replay, translated } from "../ai/recorded-claude";
import { usageMonth } from "../ai/usage";
import { job, webhookDelivery } from "../db/schema";
import { readUsage } from "../repo/ai-usage";
import { completeNewKeys, countRejectedDrafts, queueDrafts } from "../repo/auto-draft";
import { findProjectById, saveAutoDraft } from "../repo/projects";
import {
  approveTranslation,
  createKey,
  getHistory,
  getString,
  saveTranslation,
  updateSource,
} from "../repo/strings";
import { type JobDeps, runDueJobs } from "./run";
import { work } from "./work";

const MINUTE = 60_000;

type Board = { languages?: string[]; limit?: number | null; recorded?: readonly Recorded[] };

async function board({ languages = ["vi"], limit = null, recorded = [] }: Board = {}) {
  const fixture = await createProjectFixture(languages);
  const { db, project, actorId } = fixture;
  await saveAutoDraft(db, project, true);
  const target = { ...project, autoDraft: true };
  let time = now.getTime();
  const { fetch, calls } = replay(recorded);
  const deps: JobDeps = {
    db,
    storage: await createTestStorage(),
    mailer: null,
    secret: undefined,
    sendOutbound: nothingLeaves,
    clock: () => new Date(time),
    ai: {
      apiKey: "recorded-key",
      baseUrl: "https://claude.test",
      model: "claude-sonnet-5-6",
      monthlyTileLimit: limit,
      secondReaders: [],
    },
    fetch,
  };
  const add = async (name: string, sourceText: string) => {
    const key = await createKey(db, target, { name, sourceText }, actorId, deps.clock());
    await completeNewKeys(db, target, [key.id], { actorId, now: deps.clock() });
    return key.id;
  };
  return {
    ...fixture,
    project: target,
    deps,
    calls,
    add,
    run: () => runDueJobs(deps, { ...work, repeating: {} }),
    pass: (ms: number) => {
      time += ms;
    },
    tileOf: async (keyId: string, lang = "vi") =>
      (await getString(db, target, keyId)).tiles[lang] ?? null,
    used: async () => (await readUsage(db, project.workspaceId, usageMonth(now))).tiles,
    waiting: async () => (await db.select().from(job)).map(({ kind }) => kind),
  };
}

test("a new key is drafted by itself, waits for a person, and is counted once", async () => {
  const { db, project, add, run, tileOf, used, calls, waiting } = await board({
    recorded: [translated("Lưu")],
  });
  const keyId = await add("save", "Save");

  await run();
  await run();
  await queueDrafts(db, project, now);
  await run();

  expect(await tileOf(keyId)).toEqual({
    text: "Lưu",
    status: "review",
    origin: "ai",
    stale: false,
    updatedBy: null,
  });
  expect(await getHistory(db, project, { keyId, lang: "vi" })).toHaveLength(1);
  expect(await used()).toBe(1);
  expect(calls).toHaveLength(1);
  expect(await waiting()).toEqual([]);
});

test("two workers that draft the same key keep one draft", async () => {
  const { db, project, add, deps, tileOf } = await board({
    recorded: [translated("Lưu"), translated("Lưu")],
  });
  const keyId = await add("save", "Save");
  const draft = work.handlers["draft.missing"];
  const both = () => draft?.({ projectId: project.id }, deps);

  await Promise.all([both(), both()]);

  expect(await tileOf(keyId)).toMatchObject({ text: "Lưu" });
  expect(await getHistory(db, project, { keyId, lang: "vi" })).toHaveLength(1);
});

test("several keys and languages are drafted in one go", async () => {
  const { add, run, tileOf, calls } = await board({
    languages: ["vi", "ja"],
    recorded: Array.from({ length: 8 }, () => translated("x")),
  });
  const keys = [await add("a", "Apple"), await add("b", "Banana"), await add("c", "Cherry")];
  keys.push(await add("d", "Date"));

  await run();

  expect(calls).toHaveLength(8);
  for (const keyId of keys) {
    expect(await tileOf(keyId, "vi")).toMatchObject({ origin: "ai" });
    expect(await tileOf(keyId, "ja")).toMatchObject({ origin: "ai" });
  }
});

test("what the memory knows is filled without asking AI", async () => {
  const { db, project, actorId, add, run, tileOf, used, calls } = await board({
    recorded: [translated("Lưu")],
  });
  const first = await add("save", "Save");
  await run();
  await approveTranslation(
    db,
    project,
    { keyId: first, lang: "vi", text: "Lưu lại" },
    { allowed: true },
    actorId,
    now,
  );

  const second = await add("dialog.save", "Save");
  await run();

  expect(await tileOf(second)).toMatchObject({ text: "Lưu lại", origin: "memory" });
  expect(calls).toHaveLength(1);
  expect(await used()).toBe(1);
});

test("at the monthly limit no request leaves the server, and the next month goes on", async () => {
  const { add, run, pass, tileOf, used, calls, waiting } = await board({
    limit: 1,
    recorded: [translated("Một"), translated("Hai")],
  });
  await add("a", "One");
  await run();
  const second = await add("b", "Two");

  await run();

  expect(calls).toHaveLength(1);
  expect(await tileOf(second)).toBeNull();
  expect(await used()).toBe(1);
  expect(await waiting()).toEqual([]);

  pass(31 * 24 * 60 * MINUTE);
  await add("c", "Two");
  await run();
  expect(calls).toHaveLength(2);
});

test("at the word limit of the plan nothing is asked, and a draft that does not fit costs nothing", async () => {
  const { db, project, add, run, tileOf, calls, used } = await board({
    recorded: [translated("Một hai ba bốn năm sáu bảy tám chín mười"), translated("Chào")],
  });
  sellPlans(db);
  const tooLong = await add("count", "One two three four five six");
  await run();
  expect(calls).toHaveLength(1);
  expect(await tileOf(tooLong)).toBeNull();
  expect(await used()).toBe(0);

  await queueDrafts(db, project, now);
  await run();
  expect(calls).toHaveLength(1);

  const fits = await add("greet", "Hi there");
  await run();
  expect(await tileOf(fits)).toMatchObject({ text: "Chào" });
  expect(await used()).toBe(1);

  await add("full", "Stop");
  await run();
  expect(calls).toHaveLength(2);
  expect(await used()).toBe(1);
});

test("a draft that fails the checks is not asked for again until the source changes", async () => {
  const { db, project, actorId, add, run, tileOf, calls } = await board({
    recorded: [translated("Xin chào"), translated("Xin chào"), translated("Chào {{name}} nhé")],
  });
  const keyId = await add("hello", "Hello, {{name}}");

  await run();
  await queueDrafts(db, project, now);
  await run();

  expect(calls).toHaveLength(2);
  expect(await tileOf(keyId)).toBeNull();
  expect(await countRejectedDrafts(db, project)).toBe(1);

  await updateSource(
    db,
    project,
    { keyId, sourceText: "Hi, {{name}}", context: null, maxLength: null },
    actorId,
    now,
  );
  expect(await countRejectedDrafts(db, project)).toBe(0);
  await queueDrafts(db, project, now);
  await run();
  expect(await tileOf(keyId)).toMatchObject({ text: "Chào {{name}} nhé" });
});

test("when Claude cannot be reached the job waits and then goes on", async () => {
  const { add, run, pass, tileOf, used, calls } = await board({
    recorded: [refused(401, "authentication_error"), translated("Lưu")],
  });
  const keyId = await add("save", "Save");

  await run();
  expect(await tileOf(keyId)).toBeNull();
  expect(await used()).toBe(0);
  await run();
  expect(calls).toHaveLength(1);

  pass(5 * MINUTE);
  await run();
  expect(await tileOf(keyId)).toMatchObject({ text: "Lưu" });
});

test("a translation that someone writes while AI drafts is kept", async () => {
  const { db, project, actorId, add, deps, run, tileOf } = await board({
    recorded: [translated("Từ AI")],
  });
  const keyId = await add("save", "Save");
  const answer = deps.fetch;
  deps.fetch = async (...request) => {
    await saveTranslation(
      db,
      project,
      { keyId, lang: "vi", text: "Từ người", origin: "human" },
      actorId,
      now,
    );
    if (answer === undefined) throw new Error("no recorded answer");
    return answer(...request);
  };

  await run();

  expect(await tileOf(keyId)).toMatchObject({ text: "Từ người", origin: "human" });
  expect(await getHistory(db, project, { keyId, lang: "vi" })).toHaveLength(1);
});

test("a project that did not ask for it is left alone, and so is one that stopped asking", async () => {
  const { db, project, add, run, tileOf, calls } = await board();
  const keyId = await add("save", "Save");
  await saveAutoDraft(db, project, false);

  await run();

  expect(calls).toHaveLength(0);
  expect(await tileOf(keyId)).toBeNull();
  const stored = await findProjectById(db, project.id);
  if (stored === null) throw new Error("the project is gone");
  expect(stored.autoDraft).toBe(false);
  await queueDrafts(db, stored, now);
  expect(await db.select().from(job)).toEqual([]);
});

test("without an API key nothing is queued again and nothing fails", async () => {
  const { add, deps, run, waiting } = await board();
  deps.ai = { ...deps.ai, apiKey: undefined };
  await add("save", "Save");
  await run();
  expect(await waiting()).toEqual([]);
});

test("work that is looked for every ten minutes covers texts that nothing announced", async () => {
  const { db, project, actorId, deps, tileOf, calls } = await board({
    recorded: [translated("Lưu")],
  });
  const key = await createKey(db, project, { name: "save", sourceText: "Save" }, actorId, now);
  const look = work.handlers["draft.look"];
  await look?.({}, deps);
  await runDueJobs(deps, { ...work, repeating: {} }, { leaveSlow: true });
  expect(calls).toHaveLength(0);
  await runDueJobs(deps, { ...work, repeating: {} });
  expect(await tileOf(key.id)).toMatchObject({ text: "Lưu" });
  expect(await db.select().from(webhookDelivery)).toEqual([]);
});
