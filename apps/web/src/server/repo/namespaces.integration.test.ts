import { createTestDbBefore } from "tessera:test-db";
import { expect, test } from "vitest";
import { createProjectFixture, later, now, programAt } from "../../../test/project-fixture";
import { exportFile, importFile, readStatus } from "../api-v1";
import { stringKey } from "../db/schema";
import type { Db } from "../platform";
import { exportProject } from "./file-export";
import { listNamespaces } from "./namespaces";
import { changeKeys, undoOperation } from "./operations";
import { findProjectById, type Project } from "./projects";
import { createKey, deleteKey, getString, listStrings, saveTranslation } from "./strings";

const none = new URLSearchParams();
const full = ["read", "write"] as const;
const everyKey = { filter: {}, cursor: null };

const pushed = (
  db: Db,
  project: Project,
  namespace: string | undefined,
  strings: Record<string, string>,
  more: Record<string, unknown> = {},
) =>
  importFile(
    db,
    project,
    {
      kind: "source",
      filename: "en.json",
      text: `${JSON.stringify(strings, null, 2)}\n`,
      namespace,
      ...more,
    },
    none,
    full,
    programAt(now),
  );

const named = async (db: Db, project: Project, namespace?: string) =>
  (await listStrings(db, project, { namespace })).rows.map((row) => [row.namespace, row.name]);

test("files of a project hold the same key name without touching each other", async () => {
  const { db, project } = await createProjectFixture();
  await pushed(db, project, undefined, { title: "Home", "only.web": "Web" });
  await pushed(db, project, "mobile", { title: "Mobile home" });
  await pushed(db, project, "mobile", { title: "Mobile start" }, { deleteRemoved: true });

  expect(await listNamespaces(db, project)).toEqual([
    { namespace: "default", keys: 2 },
    { namespace: "mobile", keys: 1 },
  ]);
  expect(await named(db, project, "mobile")).toEqual([["mobile", "title"]]);
  expect(await named(db, project)).toHaveLength(3);
  expect((await readStatus(db, project)).project.namespaces).toEqual(["default", "mobile"]);

  await importFile(
    db,
    project,
    {
      kind: "translation",
      filename: "vi.json",
      text: '{ "title": "Trang chính", "only.web": "Web" }',
      lang: "vi",
      status: "approved",
      namespace: "mobile",
    },
    none,
    full,
    programAt(now),
  );
  const exported = (query: Record<string, string>) =>
    exportFile(db, project, new URLSearchParams({ lang: "vi", ...query }));
  expect((await exported({ namespace: "mobile" })).data).toBe('{\n  "title": "Trang chính"\n}\n');
  expect((await exported({})).data).toBe("{}\n");
  await expect(exported({ namespace: "desktop" })).rejects.toMatchObject({ status: 404 });
  await expect(exported({ namespace: "../etc" })).rejects.toMatchObject({ status: 400 });

  const files = await exportProject(db, project, {
    languages: ["en", "vi"],
    onlyApproved: false,
    missing: "omit",
  });
  expect(files.map((file) => file.name)).toEqual([
    "default/en.json",
    "default/vi.json",
    "mobile/en.json",
    "mobile/vi.json",
  ]);
});

test("each file keeps its own layout", async () => {
  const { db, project } = await createProjectFixture();
  const tabs = '{\n\t"b": "B",\n\t"a": "A"\n}';
  await pushed(db, project, undefined, { a: "A" });
  await pushed(db, project, "tabs", {}, { text: tabs });
  const source = (namespace: string) =>
    exportFile(db, project, new URLSearchParams({ lang: "en", namespace }));
  expect((await source("tabs")).data).toBe(tabs);
  expect((await source("default")).data).toBe('{\n  "a": "A"\n}\n');
});

test("keys move with their translations, a taken name stays, and undo brings them back", async () => {
  const { db, project, actorId } = await createProjectFixture();
  await pushed(db, project, undefined, { free: "Free", taken: "One", trashed: "Two" });
  await pushed(db, project, "web", { taken: "Other" });
  const gone = await createKey(
    db,
    project,
    { name: "trashed", namespace: "web", sourceText: "Gone" },
    null,
    now,
  );
  await deleteKey(db, project, gone.id, null, now);
  const free = (await listStrings(db, project, { search: "free" })).rows[0]?.id ?? "";
  await saveTranslation(db, project, { keyId: free, lang: "vi", text: "Miễn phí" }, null, now);

  const ref = { id: crypto.randomUUID(), actorId, now: later };
  const move = { action: "move", selection: everyKey, tags: [], namespace: "web" } as const;
  const expected = { changed: 1, skipped: { "already-there": 1, "name-taken": 2 } };
  expect(await changeKeys(db, project, { ...move, dryRun: true }, ref)).toMatchObject(expected);
  expect((await getString(db, project, free)).namespace).toBe("default");
  expect(await changeKeys(db, project, { ...move, dryRun: false }, ref)).toMatchObject(expected);
  expect(await getString(db, project, free)).toMatchObject({
    namespace: "web",
    tiles: { vi: { text: "Miễn phí" } },
  });

  const undo = { actorId, mayUndoOthers: false, mayTranslate: () => true };
  expect(await undoOperation(db, project, ref.id, undo, later)).toEqual({ restored: 1, kept: 0 });
  expect((await getString(db, project, free)).namespace).toBe("default");
  const source = await exportFile(db, project, new URLSearchParams({ lang: "en" }));
  expect(Object.keys(JSON.parse(source.data.toString()))).toEqual(["free", "taken", "trashed"]);
});

test("undo leaves a moved key alone when its old name was given to another key", async () => {
  const { db, project, actorId } = await createProjectFixture();
  const key = await createKey(db, project, { name: "a", sourceText: "A" }, null, now);
  const ref = { id: crypto.randomUUID(), actorId, now: later };
  await changeKeys(
    db,
    project,
    {
      action: "move",
      selection: { keyIds: [key.id] },
      tags: [],
      namespace: "web",
      dryRun: false,
    },
    ref,
  );
  await createKey(db, project, { name: "a", sourceText: "New" }, null, later);
  const undo = { actorId, mayUndoOthers: false, mayTranslate: () => true };
  expect(await undoOperation(db, project, ref.id, undo, later)).toEqual({ restored: 0, kept: 1 });
  expect((await getString(db, project, key.id)).namespace).toBe("web");
});

test("a database from before namespaces keeps every key, translation and file layout", async () => {
  const older = await createTestDbBefore("0010_");
  const layout = JSON.stringify({
    indent: "\t",
    newline: "\n",
    finalNewline: false,
    bom: false,
    head: [],
    tail: [],
  });
  await older.run("insert into workspace (id, name, slug, created_at) values ('w', 'W', 'w', 1)");
  await older.run(`insert into project
    (id, workspace_id, name, slug, source_lang, file_format, created_at, layout)
    values ('p', 'w', 'P', 'p', 'en', 'json-flat', 1, '${layout}'),
      ('q', 'w', 'Q', 'q', 'en', 'arb', 1, null)`);
  await older.run(
    "insert into project_language (project_id, lang, position) values ('p', 'vi', 0)",
  );
  await older.run(`insert into string_key (id, project_id, name, source_text, source_hash, position)
    values ('k1', 'p', 'b', 'B', 'h1', 0), ('k2', 'p', 'a', 'A', 'h2', 1)`);
  await older.run(`insert into translation (key_id, lang, text, status, origin, stale, updated_at)
    values ('k1', 'vi', 'Bê', 'approved', 'human', 0, 1)`);

  const db = await older.migrate();
  const project = await findProjectById(db, "p");
  if (project === null) throw new Error("the project was lost");
  expect((await db.select().from(stringKey)).map((key) => [key.id, key.namespace])).toEqual([
    ["k1", "default"],
    ["k2", "default"],
  ]);
  const text = async (lang: string) =>
    (await exportFile(db, project, new URLSearchParams({ lang }))).data;
  expect(await text("en")).toBe('{\n\t"b": "B",\n\t"a": "A"\n}');
  expect(await text("vi")).toBe('{\n\t"b": "Bê"\n}');
  expect(await pushed(db, project, undefined, { b: "B", a: "A" })).toMatchObject({
    result: { added: 0, changed: 0 },
  });
});
