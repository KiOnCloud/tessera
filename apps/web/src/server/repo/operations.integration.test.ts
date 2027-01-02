import { KEYS_PER_REQUEST } from "@tessera/core/api";
import { readTagFilter } from "@tessera/core/tags";
import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import {
  addUser,
  addWorkspace,
  createProjectFixture,
  later,
  now,
} from "../../../test/project-fixture";
import { operationItem } from "../db/schema";
import type { Db } from "../platform";
import {
  changeKeys,
  changeTiles,
  listRecentOperations,
  readStoredTile,
  recordDraft,
  type Selection,
  UNDO_WINDOW_MS,
  undoOperation,
} from "./operations";
import { createProject, type Project } from "./projects";
import type { Cursor } from "./string-filter";
import {
  approveTranslation,
  createKeys,
  getCoverage,
  getHistory,
  listStrings,
  saveTranslation,
  updateSource,
} from "./strings";
import { listTags, replaceKeyTags } from "./tags";
import { listTrash, restoreKeys } from "./trash";

const allowed = { allowed: true };
const everything: Selection = { filter: {}, cursor: null };
const anyone = { mayUndoOthers: false, mayTranslate: () => true };
const minutes = (count: number) => new Date(now.getTime() + count * 60_000);

const startOperation = (actorId: string, at = later) => ({
  id: crypto.randomUUID(),
  actorId,
  now: at,
});

async function idsByName(db: Db, project: Project): Promise<Record<string, string>> {
  const { rows } = await listStrings(db, project);
  return Object.fromEntries(rows.map((row) => [row.name, row.id]));
}

async function fixtureWithKeys(sources: Record<string, string>) {
  const fixture = await createProjectFixture(["vi", "ja"]);
  const keys = Object.entries(sources).map(([name, sourceText]) => ({ name, sourceText }));
  await createKeys(fixture.db, fixture.project, keys);
  return { ...fixture, ids: await idsByName(fixture.db, fixture.project) };
}

test("approving many tiles leaves only the ones that fail an error check in review", async () => {
  const { db, project, actorId } = await createProjectFixture(["vi"]);
  const names = Array.from(
    { length: 500 },
    (_unused, index) => `k${String(index).padStart(3, "0")}`,
  );
  await createKeys(
    db,
    project,
    names.map((name) => ({ name, sourceText: "Pay {amount}" })),
  );
  const broken = new Set(["k007", "k250", "k499"]);
  let cursor: Cursor | null = null;
  do {
    const page: Awaited<ReturnType<typeof listStrings>> = await listStrings(db, project, {
      cursor,
    });
    for (const row of page.rows) {
      const text = broken.has(row.name) ? "Trả tiền" : "Trả {amount}";
      await saveTranslation(db, project, { keyId: row.id, lang: "vi", text }, actorId, now);
    }
    cursor = page.nextCursor;
  } while (cursor !== null);

  const request = {
    action: "approve",
    selection: everything,
    languages: ["vi"],
    dryRun: true,
  } as const;
  const operation = startOperation(actorId);
  const expected = { changed: 497, skipped: { "failed-check": 3 }, nextCursor: null };
  expect(await changeTiles(db, project, request, operation)).toEqual(expected);
  expect(await getCoverage(db, project)).toMatchObject([{ approved: 0 }]);

  expect(await changeTiles(db, project, { ...request, dryRun: false }, operation)).toEqual(
    expected,
  );
  expect(await getCoverage(db, project)).toMatchObject([{ approved: 497, review: 3 }]);
  const left = await listStrings(db, project, { status: "review" });
  expect(left.rows.map((row) => row.name)).toEqual([...broken]);
}, 60_000);

test("a selection larger than one request continues under the same operation", async () => {
  const { db, project, actorId } = await createProjectFixture(["vi"]);
  await createKeys(
    db,
    project,
    Array.from({ length: KEYS_PER_REQUEST + 20 }, (_unused, index) => ({
      name: `k${String(index).padStart(4, "0")}`,
      sourceText: `Text ${index}`,
    })),
  );
  const operation = startOperation(actorId);
  const copy = { action: "copy-source", languages: ["vi"], dryRun: false } as const;
  const filter = { status: "missing", languages: ["vi"] } as const;

  const first = await changeTiles(
    db,
    project,
    { ...copy, selection: { filter, cursor: null } },
    operation,
  );
  expect(first.changed).toBe(KEYS_PER_REQUEST);
  const second = await changeTiles(
    db,
    project,
    { ...copy, selection: { filter, cursor: first.nextCursor } },
    operation,
  );
  expect(second).toEqual({ changed: 20, skipped: {}, nextCursor: null });

  const undone = await undoOperation(db, project, operation.id, { actorId, ...anyone }, later);
  expect(undone).toEqual({ restored: KEYS_PER_REQUEST + 20, kept: 0 });
  expect(await getCoverage(db, project)).toMatchObject([{ missing: KEYS_PER_REQUEST + 20 }]);
}, 60_000);

test("undo restores text, status and author, and keeps what somebody changed afterwards", async () => {
  const { db, project, actorId, ids } = await fixtureWithKeys({ a: "One", b: "Two", c: "Three" });
  const colleague = await addUser(db, "Minh");
  for (const [name, text] of [
    ["a", "Một"],
    ["b", "Hai"],
    ["c", "Ba"],
  ] as const) {
    await saveTranslation(
      db,
      project,
      { keyId: ids[name] ?? "", lang: "vi", text },
      colleague,
      now,
    );
  }
  const operation = startOperation(actorId);
  const cleared = await changeTiles(
    db,
    project,
    { action: "clear", selection: everything, languages: ["vi"], dryRun: false },
    operation,
  );
  expect(cleared).toEqual({ changed: 3, skipped: {}, nextCursor: null });
  await saveTranslation(
    db,
    project,
    { keyId: ids.b ?? "", lang: "vi", text: "Số hai" },
    colleague,
    minutes(1500),
  );

  const undone = await undoOperation(db, project, operation.id, { actorId, ...anyone }, later);

  expect(undone).toEqual({ restored: 2, kept: 1 });
  const { rows } = await listStrings(db, project);
  expect(rows.map((row) => row.tiles.vi)).toMatchObject([
    { text: "Một", status: "review", updatedBy: "Minh" },
    { text: "Số hai", status: "review", updatedBy: "Minh" },
    { text: "Ba", status: "review", updatedBy: "Minh" },
  ]);
  const history = await getHistory(db, project, { keyId: ids.a ?? "", lang: "vi" });
  expect(history.map((event) => event.text)).toEqual(["Một", "", "Một"]);
});

test("a translation whose source changed after the action is not brought back as approved", async () => {
  const { db, project, actorId, ids } = await fixtureWithKeys({ a: "One" });
  const at = { keyId: ids.a ?? "", lang: "vi" };
  await approveTranslation(db, project, { ...at, text: "Một" }, allowed, actorId, now);
  const operation = startOperation(actorId);
  await changeTiles(
    db,
    project,
    { action: "unapprove", selection: everything, languages: ["vi"], dryRun: false },
    operation,
  );
  await updateSource(db, project, { keyId: at.keyId, sourceText: "First" }, actorId, later);

  const undone = await undoOperation(db, project, operation.id, { actorId, ...anyone }, later);

  expect(undone).toEqual({ restored: 0, kept: 1 });
  expect((await listStrings(db, project)).rows[0]?.tiles.vi).toMatchObject({
    status: "review",
    stale: true,
  });
});

test("an action touches only the tiles that the status filter leaves bright", async () => {
  const { db, project, actorId, ids } = await fixtureWithKeys({ a: "One" });
  const keyId = ids.a ?? "";
  await saveTranslation(db, project, { keyId, lang: "vi", text: "Một" }, actorId, now);
  await approveTranslation(db, project, { keyId, lang: "ja", text: "一" }, allowed, actorId, now);

  await changeTiles(
    db,
    project,
    {
      action: "clear",
      selection: { keyIds: [keyId] },
      languages: ["vi", "ja"],
      status: "review",
      dryRun: false,
    },
    startOperation(actorId),
  );

  const [row] = (await listStrings(db, project)).rows;
  expect(Object.keys(row?.tiles ?? {})).toEqual(["ja"]);
});

test("only missing tiles receive the source text", async () => {
  const { db, project, actorId, ids } = await fixtureWithKeys({ a: "One", b: "Two" });
  await saveTranslation(db, project, { keyId: ids.a ?? "", lang: "vi", text: "Một" }, actorId, now);

  const result = await changeTiles(
    db,
    project,
    { action: "copy-source", selection: everything, languages: ["vi"], dryRun: false },
    startOperation(actorId),
  );

  expect(result).toEqual({ changed: 1, skipped: { "has-translation": 1 }, nextCursor: null });
  const { rows } = await listStrings(db, project);
  expect(rows.map((row) => row.tiles.vi?.text)).toEqual(["Một", "Two"]);
});

test("tags filter keys by name, by beginning and by exclusion, whatever the case", async () => {
  const { db, project, actorId, ids } = await fixtureWithKeys({ a: "1", b: "2", c: "3", d: "4" });
  await replaceKeyTags(db, project, ids.a ?? "", ["iOS", "release-1"]);
  await changeKeys(
    db,
    project,
    {
      action: "tag",
      selection: { keyIds: [ids.a ?? "", ids.b ?? "", ids.c ?? ""] },
      tags: ["IOS", "old"],
      dryRun: false,
    },
    startOperation(actorId),
  );
  await replaceKeyTags(db, project, ids.c ?? "", ["release-2"]);

  const named = async (filter: string) =>
    (await listStrings(db, project, { tags: readTagFilter(filter) })).rows.map((row) => row.name);
  expect(await named("ios")).toEqual(["a", "b"]);
  expect(await named("Release-*")).toEqual(["a", "c"]);
  expect(await named("release-*,-OLD")).toEqual(["c"]);
  expect(await named("-*")).toEqual(["d"]);
  expect(await listTags(db, project)).toEqual([
    { tag: "iOS", keys: 2 },
    { tag: "old", keys: 2 },
    { tag: "release-1", keys: 1 },
    { tag: "release-2", keys: 1 },
  ]);
});

test("undoing tags gives every key the tags it had before", async () => {
  const { db, project, actorId, ids } = await fixtureWithKeys({ a: "1", b: "2" });
  await replaceKeyTags(db, project, ids.a ?? "", ["ios"]);
  const both: Selection = { keyIds: Object.values(ids) };
  const tagging = startOperation(actorId);
  await changeKeys(
    db,
    project,
    { action: "tag", selection: both, tags: ["ios", "web"], dryRun: false },
    tagging,
  );
  const untagging = startOperation(actorId);
  await changeKeys(
    db,
    project,
    { action: "untag", selection: both, tags: ["IOS"], dryRun: false },
    untagging,
  );
  const tagsNow = async () => (await listStrings(db, project)).rows.map((row) => row.tags);
  expect(await tagsNow()).toEqual([["web"], ["web"]]);

  await undoOperation(db, project, untagging.id, { actorId, ...anyone }, later);
  expect(await tagsNow()).toEqual([
    ["ios", "web"],
    ["ios", "web"],
  ]);
  await undoOperation(db, project, tagging.id, { actorId, ...anyone }, later);
  expect(await tagsNow()).toEqual([["ios"], []]);
});

test("deleted keys leave the board, wait in the trash and come back with their translations", async () => {
  const { db, project, actorId, ids } = await fixtureWithKeys({ a: "One", b: "Two", c: "Three" });
  await saveTranslation(db, project, { keyId: ids.a ?? "", lang: "vi", text: "Một" }, actorId, now);
  const operation = startOperation(actorId);
  await changeKeys(
    db,
    project,
    {
      action: "delete",
      selection: { keyIds: [ids.a ?? "", ids.b ?? ""] },
      tags: [],
      dryRun: false,
    },
    operation,
  );
  const names = async () => (await listStrings(db, project)).rows.map((row) => row.name);
  expect(await names()).toEqual(["c"]);
  expect(await listTrash(db, project)).toMatchObject({
    total: 2,
    keys: [
      { name: "a", translations: 1 },
      { name: "b", translations: 0 },
    ],
  });

  await restoreKeys(db, project, [ids.b ?? ""], null, now);
  expect(await names()).toEqual(["b", "c"]);
  const undone = await undoOperation(db, project, operation.id, { actorId, ...anyone }, later);
  expect(undone).toEqual({ restored: 1, kept: 1 });
  const { rows } = await listStrings(db, project);
  expect(rows[0]?.tiles.vi).toMatchObject({ text: "Một" });
});

test("undo is refused for a stranger, twice, and after a day", async () => {
  const { db, project, actorId } = await fixtureWithKeys({ a: "One" });
  const copy = async () => {
    const operation = startOperation(actorId);
    await changeTiles(
      db,
      project,
      { action: "copy-source", selection: everything, languages: ["vi"], dryRun: false },
      operation,
    );
    return operation;
  };
  const operation = await copy();
  const undo = (by: string, others: boolean, at = later) =>
    undoOperation(
      db,
      project,
      operation.id,
      { actorId: by, mayUndoOthers: others, mayTranslate: () => true },
      at,
    );
  await expect(undo("somebody", false)).rejects.toMatchObject({ status: 403 });
  await expect(
    undoOperation(
      db,
      project,
      operation.id,
      { actorId, mayUndoOthers: false, mayTranslate: () => false },
      later,
    ),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    undo(actorId, false, new Date(later.getTime() + UNDO_WINDOW_MS + 1)),
  ).rejects.toMatchObject({ status: 410 });
  expect(await undo("somebody", true)).toEqual({ restored: 1, kept: 0 });
  await expect(undo(actorId, false)).rejects.toMatchObject({ status: 409 });
});

test("an operation of one project or person cannot be continued by another", async () => {
  const { db, project, actorId } = await fixtureWithKeys({ a: "One" });
  const other = await createProject(
    db,
    {
      workspaceId: await addWorkspace(db, "Other"),
      name: "Other",
      sourceLang: "en",
      fileFormat: "json-flat",
      languages: ["vi"],
    },
    now,
  );
  const operation = startOperation(actorId);
  const copy = {
    action: "copy-source",
    selection: everything,
    languages: ["vi"],
    dryRun: false,
  } as const;
  await changeTiles(db, project, copy, operation);

  await expect(
    changeTiles(db, project, { ...copy, action: "clear" }, operation),
  ).rejects.toMatchObject({ status: 409 });
  await expect(
    changeTiles(db, project, { ...copy, languages: ["ja"] }, { ...operation, actorId: "other" }),
  ).rejects.toMatchObject({ status: 409 });
  await expect(
    undoOperation(db, other, operation.id, { actorId, ...anyone }, later),
  ).rejects.toMatchObject({ status: 404 });
});

test("AI drafts of one run are one operation that undo takes back", async () => {
  const { db, project, actorId, ids } = await fixtureWithKeys({ a: "One", b: "Two" });
  const operation = startOperation(actorId);
  for (const keyId of Object.values(ids)) {
    const at = { keyId, lang: "vi" };
    const before = await readStoredTile(db, at);
    await saveTranslation(db, project, { ...at, text: "Nháp", origin: "ai" }, actorId, later);
    const after = await readStoredTile(db, at);
    if (after === null) throw new Error("the draft was not stored");
    await recordDraft(db, project, at, { before, after }, operation);
  }
  expect(await listRecentOperations(db, project, later)).toMatchObject([
    { id: operation.id, action: "draft", actor: "Linh", undone: false, items: 2 },
  ]);

  await undoOperation(db, project, operation.id, { actorId, ...anyone }, later);

  expect(await getCoverage(db, project)).toMatchObject([{ missing: 2 }, { missing: 2 }]);
  expect(
    await db.select().from(operationItem).where(eq(operationItem.operationId, operation.id)),
  ).toHaveLength(2);
});
