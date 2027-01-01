import { countWords } from "@tessera/core/words";
import { eq, sql } from "drizzle-orm";
import { expect, test, vi } from "vitest";
import { PLANS } from "../../../test/billing-catalogue";
import { sellPlans } from "../../../test/billing-fixture";
import {
  addWorkspace,
  createProjectFixture,
  later,
  now,
  reloadProject,
} from "../../../test/project-fixture";
import { limitsOf, readPlans } from "../billing/plans";
import { wordCount, workspacePlan } from "../db/schema";
import type { Db } from "../platform";
import { completeNewKeys } from "./auto-draft";
import { deleteProject, purgeKeys } from "./deletion";
import { applySourceImport, applyTranslationImport } from "./files";
import { changeKeys, changeTiles, undoOperation } from "./operations";
import {
  countNextKeys,
  ensurePlansEverywhere,
  readWorkspacePlan,
  recountEverything,
  recountSince,
} from "./plan";
import {
  addProjectLanguage,
  createProject,
  type Project,
  removeProjectLanguage,
  saveMemorySettings,
} from "./projects";
import {
  approveTranslation,
  createKey,
  createKeys,
  deleteKey,
  listStrings,
  saveTranslation,
  updateSource,
} from "./strings";
import { restoreKeys } from "./trash";
import { PLAN_LIMIT } from "./word-count";

const OVER = { status: PLAN_LIMIT, message: expect.stringContaining("words of your plan") };
const BILLING_TABLES = /word_count|workspace_plan|credit_grant|billing_event/;

async function liveWords(db: Db, workspaceId: string): Promise<number> {
  const rows = await db.all<{ text: string; lang: string }>(sql`
    select source_text as text, source_lang as lang from string_key
      join project on project.id = project_id
      where workspace_id = ${workspaceId} and project.deleted_at is null
        and string_key.deleted_at is null
    union all
    select translation.text, translation.lang from translation
      join string_key on string_key.id = key_id
      join project on project.id = string_key.project_id
      join project_language on project_language.project_id = project.id
        and project_language.lang = translation.lang
      where workspace_id = ${workspaceId} and project.deleted_at is null
        and string_key.deleted_at is null`);
  return rows.reduce((total, { text, lang }) => total + countWords(text, lang), 0);
}

const usedWords = async (db: Db, workspaceId: string) =>
  (await readWorkspacePlan(db, workspaceId, now)).words;

const setLimit = (db: Db, wordLimit: number | null) => db.update(workspacePlan).set({ wordLimit });

async function countAll(db: Db, at = now): Promise<number> {
  for (let turn = 1; turn < 100; turn++) {
    if ((await countNextKeys(db, at)) === "done") return turn;
  }
  throw new Error("the count does not end");
}

async function meteredBoard(wordLimit: number | null = null) {
  const fixture = await createProjectFixture(["vi", "de"]);
  const { db, workspaceId, project, actorId } = fixture;
  sellPlans(db);
  await readWorkspacePlan(db, workspaceId, now);
  await setLimit(db, wordLimit);
  const add = (name: string, sourceText: string) =>
    createKey(db, project, { name, sourceText }, actorId, now);
  const translate = (keyId: string, lang: string, text: string) =>
    saveTranslation(db, project, { keyId, lang, text }, actorId, now);
  return { ...fixture, add, translate };
}

const file = (entries: Record<string, string>) => ({
  filename: "en.json",
  data: JSON.stringify(entries),
  format: "json-flat" as const,
});
const operationBy = (actorId: string) => ({ id: crypto.randomUUID(), actorId, now: later });
const anyone = { mayUndoOthers: false, mayTranslate: () => true };

test("every way to change texts keeps the count equal to the words that are stored", async () => {
  const { db, workspaceId, project, actorId, add, translate } = await meteredBoard();
  const agrees = async (what: string) =>
    expect([what, await usedWords(db, workspaceId)]).toEqual([
      what,
      await liveWords(db, workspaceId),
    ]);

  const pay = await add("pay", "Pay your bill now");
  const save = await add("save", "Save all changes");
  expect(await usedWords(db, workspaceId)).toBe(7);
  await translate(pay.id, "vi", "Thanh toán hóa đơn ngay");
  await translate(pay.id, "de", "Rechnung jetzt bezahlen");
  await agrees("translations");
  await translate(pay.id, "vi", "Trả ngay");
  await agrees("a shorter translation");
  await approveTranslation(
    db,
    project,
    { keyId: pay.id, lang: "vi", text: "Trả tiền ngay bây giờ" },
    { allowed: true },
    actorId,
    later,
  );
  await agrees("an approval with new text");
  await updateSource(db, project, { keyId: pay.id, sourceText: "Pay" }, actorId, later);
  await agrees("a shorter source");
  await deleteKey(db, project, pay.id, actorId, later);
  await agrees("a deleted key");
  await restoreKeys(db, project, [pay.id], actorId, later);
  await agrees("a restored key");

  const cleared = operationBy(actorId);
  await changeTiles(
    db,
    project,
    {
      action: "clear",
      selection: { filter: {}, cursor: null },
      languages: ["vi", "de"],
      dryRun: false,
    },
    cleared,
  );
  await agrees("cleared tiles");
  await undoOperation(db, project, cleared.id, { actorId, ...anyone }, later);
  await agrees("an undone clear");

  const removed = operationBy(actorId);
  const everything = { filter: {}, cursor: null };
  await changeKeys(
    db,
    project,
    { action: "delete", selection: everything, tags: [], dryRun: false },
    removed,
  );
  expect(await usedWords(db, workspaceId)).toBe(0);
  await undoOperation(db, project, removed.id, { actorId, ...anyone }, later);
  await agrees("an undone deletion");

  await applySourceImport(
    db,
    project,
    file({ pay: "Pay the whole bill", fresh: "A new text" }),
    { deleteRemoved: true },
    actorId,
    later,
  );
  await agrees("a source import that deletes");
  await applyTranslationImport(
    db,
    project,
    { ...file({ pay: "Trả hết", fresh: "Một văn bản mới" }), filename: "vi.json" },
    { lang: "vi", status: "approved" },
    actorId,
    later,
  );
  await agrees("a translation import");

  await removeProjectLanguage(db, project, "vi");
  await agrees("a removed language");
  await addProjectLanguage(db, await reloadProject(db, project), "vi");
  await agrees("a language that is back");
  await purgeKeys(db, project, [save.id]);
  await agrees("a purged key");

  const other = await createProject(
    db,
    {
      workspaceId,
      name: "Other",
      sourceLang: "en",
      fileFormat: "json-flat",
      languages: ["vi"],
    },
    now,
  );
  await createKeys(db, other, [{ name: "one", sourceText: "One more project" }]);
  await agrees("a second project");
  const before = await usedWords(db, workspaceId);
  await recountEverything(db);
  await countAll(db);
  expect(await usedWords(db, workspaceId)).toBe(before);
  await deleteProject(db, other, "Other", later);
  await agrees("a deleted project");
  expect(await usedWords(db, workspaceId)).toBe(before - 3);
});

test("a write that goes past the plan changes nothing, and the next one that fits is taken", async () => {
  const { db, workspaceId, project, actorId, add, translate } = await meteredBoard(5);
  const key = await add("pay", "Pay your bill");

  await expect(translate(key.id, "vi", "Trả hóa đơn ngay")).rejects.toMatchObject(OVER);
  await expect(add("more", "Three more words")).rejects.toMatchObject(OVER);
  await expect(
    applySourceImport(
      db,
      project,
      file({ pay: "Pay", other: "One two three four five" }),
      { deleteRemoved: false },
      actorId,
      later,
    ),
  ).rejects.toMatchObject(OVER);
  const { rows } = await listStrings(db, project);
  expect(rows).toMatchObject([{ name: "pay", sourceText: "Pay your bill" }]);
  expect(rows[0]?.tiles.vi).toBeUndefined();
  expect(await usedWords(db, workspaceId)).toBe(3);

  await translate(key.id, "vi", "Trả tiền");
  expect(await usedWords(db, workspaceId)).toBe(5);
});

test("a workspace over its limit can still shorten, approve and delete", async () => {
  const { db, workspaceId, project, actorId, add, translate } = await meteredBoard();
  const key = await add("pay", "Pay your whole bill right now");
  await translate(key.id, "vi", "Trả hóa đơn ngay");
  await setLimit(db, 2);

  await approveTranslation(
    db,
    project,
    { keyId: key.id, lang: "vi" },
    { allowed: true },
    actorId,
    later,
  );
  await updateSource(db, project, { keyId: key.id, sourceText: "Pay the bill" }, actorId, later);
  await updateSource(db, project, { keyId: key.id, sourceText: "Cover the bill" }, actorId, later);
  await expect(translate(key.id, "de", "Zahlen")).rejects.toMatchObject(OVER);
  await deleteKey(db, project, key.id, actorId, later);
  expect(await usedWords(db, workspaceId)).toBe(0);
  await expect(restoreKeys(db, project, [key.id], actorId, later)).rejects.toMatchObject(OVER);
});

test("a request that names keys of another project does not change what is counted", async () => {
  const { db, project, workspaceId, actorId, add } = await meteredBoard();
  const own = await add("own", "One two");
  await deleteKey(db, project, own.id, actorId, now);
  const gone = await createProject(
    db,
    { workspaceId, name: "Gone", sourceLang: "en", languages: ["vi"], fileFormat: "json-flat" },
    now,
  );
  const foreign = await createKey(
    db,
    gone,
    { name: "foreign", sourceText: "One two three" },
    actorId,
    now,
  );
  await add("kept", "Four more words here");
  await deleteProject(db, gone, gone.name, now);
  await restoreKeys(db, project, [own.id, foreign.id], actorId, now);
  expect(await usedWords(db, workspaceId)).toBe(6);
});

test("two writes at once cannot both take the last words", async () => {
  const { db, workspaceId, add } = await meteredBoard(4);
  const results = await Promise.allSettled([
    add("one", "Three short words"),
    add("two", "Three other words"),
  ]);
  expect(results.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
  expect(await usedWords(db, workspaceId)).toBe(3);
});

test("a fill from memory that does not fit leaves the new key as it is", async () => {
  const { db, workspaceId, project, actorId, add, translate } = await meteredBoard();
  await saveMemorySettings(db, project, { memoryFill: true, sharesMemory: false });
  const filling = { ...project, memoryFill: true };
  const key = await add("pay", "Pay your bill");
  await translate(key.id, "vi", "Trả hóa đơn ngay");
  await approveTranslation(
    db,
    filling,
    { keyId: key.id, lang: "vi" },
    { allowed: true },
    actorId,
    now,
  );
  const used = await usedWords(db, workspaceId);
  await setLimit(db, used + 3);

  const same = await add("pay.again", "Pay your bill");
  await completeNewKeys(db, filling, [same.id], { actorId, now: later });
  expect(await usedWords(db, workspaceId)).toBe(used + 3);
});

test("turning billing on counts what is stored, and refuses nothing until that is done", async () => {
  const { db, workspaceId, project, actorId } = await createProjectFixture(["vi"]);
  const many = Array.from({ length: 450 }, (_, at) => ({
    name: `key.${at}`,
    sourceText: `Text number ${at}`,
    namespace: at % 2 === 0 ? "app" : "web",
  }));
  await createKeys(db, project, many);
  const { rows } = await listStrings(db, project);
  const [first, second] = rows;
  if (first === undefined || second === undefined) throw new Error("expected keys");
  await saveTranslation(
    db,
    project,
    { keyId: first.id, lang: "vi", text: "Văn bản số" },
    actorId,
    now,
  );
  await deleteKey(db, project, second.id, actorId, now);

  sellPlans(db);
  await ensurePlansEverywhere(db);
  expect(await readWorkspacePlan(db, workspaceId, now)).toMatchObject({
    planId: "free",
    wordLimit: 10,
    countedAt: null,
  });
  await countNextKeys(db, now);
  await createKey(db, project, { name: "during", sourceText: "While it counts" }, actorId, now);
  await updateSource(
    db,
    project,
    { keyId: first.id, sourceText: "Changed while it counts" },
    actorId,
    now,
  );
  expect(await countAll(db)).toBeGreaterThan(2);

  expect(await readWorkspacePlan(db, workspaceId, now)).toMatchObject({
    words: await liveWords(db, workspaceId),
    countedAt: now,
    countCursor: null,
  });
  await expect(
    createKey(db, project, { name: "late", sourceText: "Too late" }, actorId, now),
  ).rejects.toMatchObject(OVER);
});

test("a daily count repairs a wrong total without lifting the limit meanwhile", async () => {
  const { db, workspaceId, add } = await meteredBoard(5);
  const key = await add("pay", "Pay your bill");
  await db.update(wordCount).set({ words: 1, counted: 1 }).where(eq(wordCount.keyId, key.id));
  await db.update(workspacePlan).set({ words: 1 });

  await recountSince(db, now);
  expect(await countNextKeys(db, later)).toBe("done");
  await recountSince(db, later);
  await expect(add("more", "One two three four five")).rejects.toMatchObject(OVER);
  await countAll(db, later);
  expect(await usedWords(db, workspaceId)).toBe(3);
});

test("a new workspace starts counted, on the free plan", async () => {
  const { db } = await createProjectFixture();
  sellPlans(db);
  const workspaceId = await addWorkspace(db, "New");
  const { free } = readPlans(JSON.stringify(PLANS), undefined);
  expect(await readWorkspacePlan(db, workspaceId, now)).toMatchObject({
    ...limitsOf(free, null),
    planId: "free",
    words: 0,
    countedAt: now,
  });
});

async function useEverything(db: Db, project: Project, actorId: string): Promise<void> {
  const key = await createKey(db, project, { name: "a", sourceText: "One two" }, actorId, now);
  await saveTranslation(db, project, { keyId: key.id, lang: "vi", text: "Một hai" }, actorId, now);
  await approveTranslation(
    db,
    project,
    { keyId: key.id, lang: "vi" },
    { allowed: true },
    actorId,
    now,
  );
  await applySourceImport(
    db,
    project,
    file({ a: "One", b: "Two" }),
    { deleteRemoved: false },
    actorId,
    now,
  );
  await changeTiles(
    db,
    project,
    {
      action: "clear",
      selection: { filter: {}, cursor: null },
      languages: ["vi"],
      dryRun: false,
    },
    operationBy(actorId),
  );
  await deleteKey(db, project, key.id, actorId, now);
  await restoreKeys(db, project, [key.id], actorId, now);
  await removeProjectLanguage(db, project, "vi");
  await deleteProject(db, project, "Demo", now);
}

function watchStatements(db: Db): { sql: string[]; batches: number[] } {
  const seen = { sql: [] as string[], batches: [] as number[] };
  const batch = db.batch.bind(db);
  vi.spyOn(db, "batch").mockImplementation((statements) => {
    seen.batches.push(statements.length);
    for (const statement of statements) {
      if ("toSQL" in statement && typeof statement.toSQL === "function") {
        seen.sql.push(String(statement.toSQL().sql));
      }
    }
    return batch(statements);
  });
  return seen;
}

test("without billing a write has no extra statement and nothing is counted", async () => {
  const off = await createProjectFixture(["vi"]);
  const without = watchStatements(off.db);
  await useEverything(off.db, off.project, off.actorId);
  expect(without.sql.length).toBeGreaterThan(10);
  expect(without.sql.filter((statement) => BILLING_TABLES.test(statement))).toEqual([]);
  expect(await off.db.select().from(wordCount)).toEqual([]);
  expect(await off.db.select().from(workspacePlan)).toEqual([]);

  const on = await createProjectFixture(["vi"]);
  sellPlans(on.db);
  const counted = watchStatements(on.db);
  await useEverything(on.db, on.project, on.actorId);
  const own = counted.sql.filter((statement) => !BILLING_TABLES.test(statement));
  expect(own.toSorted()).toEqual(without.sql.toSorted());
});
