import { readTmx, type TmxUnit, writeTmx } from "@tessera/core/memory/tmx";
import { expect, test } from "vitest";
import { addWorkspace, createProjectFixture, later, now } from "../../../test/project-fixture";
import type { Db } from "../platform";
import { applySourceImport } from "./files";
import {
  exportMemory,
  forgetMemoryFile,
  importMemory,
  listMemoryFiles,
  suggestFromMemory,
} from "./memory";
import { changeTiles, listRecentOperations, undoOperation } from "./operations";
import {
  createProject,
  type Project,
  readProjectContext,
  requireProject,
  saveMemorySettings,
  saveProjectContext,
} from "./projects";
import {
  approveTranslation,
  createKey,
  getHistory,
  listStrings,
  saveTranslation,
  updateSource,
} from "./strings";

const sharing = { memoryFill: true, sharesMemory: true };

async function addProject(db: Db, workspaceId: string, name: string, sourceLang = "en") {
  return createProject(
    db,
    { workspaceId, name, sourceLang, fileFormat: "json-flat", languages: ["vi", "ja"] },
    now,
  );
}

async function share(db: Db, project: Project): Promise<Project> {
  await saveMemorySettings(db, project, sharing);
  return requireProject(db, project.workspaceId, project.slug);
}

async function approved(
  db: Db,
  project: Project,
  entry: { name: string; source: string; text: string; lang?: string },
) {
  const key = await createKey(
    db,
    project,
    { name: entry.name, sourceText: entry.source },
    null,
    now,
  );
  await approveTranslation(
    db,
    project,
    { keyId: key.id, lang: entry.lang ?? "vi", text: entry.text },
    { allowed: true },
    null,
    now,
  );
  return key;
}

const sourceFile = (strings: Record<string, string>) => ({
  filename: "en.json",
  format: "json-flat" as const,
  text: JSON.stringify(strings),
});

const push = (db: Db, project: Project, strings: Record<string, string>, actorId: string | null) =>
  applySourceImport(db, project, sourceFile(strings), { deleteRemoved: false }, actorId, later);

async function tilesOf(db: Db, project: Project, name: string) {
  const { rows } = await listStrings(db, project);
  return rows.find((row) => row.name === name)?.tiles ?? {};
}

const memoryFile = (...units: [string, string][]) =>
  writeTmx(
    units.map(
      ([source, text]): TmxUnit => ({
        source,
        sourceLang: "en",
        translations: [{ lang: "vi", text }],
      }),
    ),
    "en",
  );

test("a new key with an approved text is filled for review, and the fill can be undone", async () => {
  const { db, project, actorId } = await createProjectFixture();
  await approved(db, project, { name: "cart.pay", source: "Pay now", text: "Thanh toán ngay" });

  const result = await push(
    db,
    project,
    { "cart.pay": "Pay now", "order.pay": "Pay now", "order.title": "Your order" },
    actorId,
  );

  expect(result.filledFromMemory).toBe(1);
  expect(await tilesOf(db, project, "order.pay")).toEqual({
    vi: {
      text: "Thanh toán ngay",
      status: "review",
      origin: "memory",
      stale: false,
      updatedBy: "Linh",
    },
  });
  expect(await tilesOf(db, project, "order.title")).toEqual({});
  const { rows } = await listStrings(db, project);
  const filled = rows.find((row) => row.name === "order.pay")?.id ?? "";
  expect(await getHistory(db, project, { keyId: filled, lang: "vi" })).toMatchObject([
    { text: "Thanh toán ngay", status: "review", origin: "memory", actor: "Linh" },
  ]);

  const [operation] = await listRecentOperations(db, project, later);
  expect(operation).toMatchObject({ action: "memory", items: 1, undone: false });
  await undoOperation(
    db,
    project,
    operation?.id ?? "",
    { actorId, mayUndoOthers: false, mayTranslate: () => true },
    later,
  );
  expect(await tilesOf(db, project, "order.pay")).toEqual({});
});

test("nothing is filled from answers that differ, wait for review, or belong to an older source", async () => {
  const { db, project } = await createProjectFixture();
  await approved(db, project, { name: "a", source: "Open", text: "Mở" });
  await approved(db, project, { name: "b", source: "Open", text: "Đang mở" });
  const draft = await createKey(db, project, { name: "c", sourceText: "Close" }, null, now);
  await saveTranslation(db, project, { keyId: draft.id, lang: "vi", text: "Đóng" }, null, now);
  const reworded = await approved(db, project, { name: "d", source: "Save", text: "Lưu" });
  await updateSource(
    db,
    project.workspaceId,
    { keyId: reworded.id, sourceText: "Keep" },
    null,
    now,
  );

  const result = await push(
    db,
    project,
    { open: "Open", close: "Close", save: "Save", keep: "Keep" },
    null,
  );
  expect(result.filledFromMemory).toBe(0);

  const { skipped } = await changeTiles(
    db,
    project,
    {
      action: "memory",
      selection: { filter: {}, cursor: null },
      languages: ["vi"],
      status: "missing",
      dryRun: true,
    },
    { id: crypto.randomUUID(), actorId: null, now },
  );
  expect(skipped).toEqual({ "differs-in-memory": 1, "not-in-memory": 3 });
});

test("a remembered text that fails a check of this project stays out", async () => {
  const { db, project } = await createProjectFixture();
  await importMemory(
    db,
    project,
    { filename: "old.tmx", text: memoryFile(["Hi {{name}}", "Chào bạn"]) },
    now,
  );
  expect((await push(db, project, { hi: "Hi {{name}}" }, null)).filledFromMemory).toBe(0);
  expect(await tilesOf(db, project, "hi")).toEqual({});
});

test("a project that turned the fill off is left alone", async () => {
  const { db, project } = await createProjectFixture();
  await approved(db, project, { name: "a", source: "Pay", text: "Thanh toán" });
  await saveMemorySettings(db, project, { memoryFill: false, sharesMemory: false });
  const off = await requireProject(db, project.workspaceId, project.slug);
  expect((await push(db, off, { a: "Pay", b: "Pay" }, null)).filledFromMemory).toBe(0);
});

test("projects exchange texts only when both share, in one workspace and from one source language", async () => {
  const { db, project, workspaceId } = await createProjectFixture();
  const shop = await addProject(db, workspaceId, "Shop");
  await approved(db, shop, { name: "pay", source: "Pay with card", text: "Trả bằng thẻ" });
  const key = await createKey(db, project, { name: "x", sourceText: "Pay with card" }, null, now);
  const at = { keyId: key.id, lang: "vi", text: "Pay with card" };
  const seenBy = async (reader: Project) => (await suggestFromMemory(db, reader, at, 5)).length;
  const filledIn = async (reader: Project, name: string) =>
    (await push(db, reader, { x: "Pay with card", [name]: "Pay with card" }, null))
      .filledFromMemory;

  expect(await seenBy(project)).toBe(0);
  expect(await filledIn(project, "neither")).toBe(0);

  const readerShares = await share(db, project);
  expect(await seenBy(readerShares)).toBe(0);
  expect(await filledIn(readerShares, "reader")).toBe(0);

  await share(db, shop);
  expect(await seenBy(project)).toBe(0);
  expect(await filledIn(readerShares, "both")).toBe(1);
  expect(await suggestFromMemory(db, readerShares, at, 5)).toEqual([
    {
      source: "Pay with card",
      text: "Trả bằng thẻ",
      similarity: 1,
      from: { kind: "key", project: "Shop", key: "pay" },
    },
  ]);

  const french = await share(db, await addProject(db, workspaceId, "French", "fr"));
  expect(await seenBy(french)).toBe(0);
  const elsewhere = await share(
    db,
    await addProject(db, await addWorkspace(db, "Other"), "Elsewhere"),
  );
  expect(await seenBy(elsewhere)).toBe(0);
});

test("suggestions are the most similar approved texts, each translation once", async () => {
  const { db, project } = await createProjectFixture();
  const entries = [
    ["a", "Delete this file?", "Xóa tệp này?"],
    ["b", "Delete this folder?", "Xóa thư mục này?"],
    ["c", "delete this file", "Xóa tệp này?"],
    ["d", "Welcome back", "Chào mừng trở lại"],
    ["e", "100% of files_ready", "Tất cả tệp đã sẵn sàng"],
  ] as const;
  for (const [name, source, text] of entries) await approved(db, project, { name, source, text });
  await approved(db, project, { name: "f", source: "Delete this file", text: "削除", lang: "ja" });
  const at = { keyId: "none", lang: "vi" };

  expect(
    (await suggestFromMemory(db, project, { ...at, text: "Delete this file?" }, 5)).map(
      ({ text, similarity }) => [text, similarity >= 0.5 && similarity <= 1],
    ),
  ).toEqual([
    ["Xóa tệp này?", true],
    ["Xóa thư mục này?", true],
  ]);
  expect(await suggestFromMemory(db, project, { ...at, text: "%%%_" }, 5)).toEqual([]);
  expect(await suggestFromMemory(db, project, { ...at, text: "100% of files_ready!" }, 5)).toEqual([
    expect.objectContaining({ similarity: 0.98 }),
  ]);
});

test("a memory file is imported, suggested, listed, replaced and forgotten", async () => {
  const { db, project } = await createProjectFixture();
  const text = writeTmx(
    [
      {
        source: "Log out",
        sourceLang: "en",
        translations: [
          { lang: "vi-VN", text: "Đăng xuất" },
          { lang: "de", text: "Abmelden" },
        ],
      },
    ],
    "en",
  );
  expect(await importMemory(db, project, { filename: "old.tmx", text }, now)).toEqual({
    saved: 1,
    skipped: { "other-language": 1 },
  });
  const suggested = () =>
    suggestFromMemory(db, project, { keyId: "none", lang: "vi", text: "Log out" }, 5);
  expect(await suggested()).toEqual([
    {
      source: "Log out",
      text: "Đăng xuất",
      similarity: 1,
      from: { kind: "file", name: "old.tmx" },
    },
  ]);
  expect((await push(db, project, { logout: "Log out" }, null)).filledFromMemory).toBe(1);

  await importMemory(
    db,
    project,
    { filename: "new.tmx", text: memoryFile(["Log out", "Thoát"]) },
    later,
  );
  expect(await listMemoryFiles(db, project)).toEqual([
    { name: "new.tmx", entries: 1, importedAt: later },
  ]);
  await forgetMemoryFile(db, project, "new.tmx");
  expect(await suggested()).toEqual([]);
  expect(await listMemoryFiles(db, project)).toEqual([]);
  await expect(
    importMemory(db, project, { filename: "x.tmx", text: "{}" }, now),
  ).rejects.toMatchObject({ status: 400 });
});

test("an export holds approved translations and imported entries, and reads back into another project", async () => {
  const { db, project, workspaceId } = await createProjectFixture();
  await approved(db, project, { name: "a", source: "Pay", text: "Thanh toán" });
  await approved(db, project, { name: "b", source: "Save & exit", text: "Lưu & thoát" });
  await importMemory(
    db,
    project,
    { filename: "old.tmx", text: memoryFile(["Pay", "Trả tiền"], ["Stop", "Dừng"]) },
    now,
  );

  const file = await exportMemory(db, project, 1);
  expect(file).toMatchObject({ name: "demo.tmx", parts: 1 });
  expect(readTmx(file.text, "en").units.map((unit) => [unit.source, unit.translations])).toEqual([
    ["Pay", [{ lang: "vi", text: "Thanh toán" }]],
    ["Save & exit", [{ lang: "vi", text: "Lưu & thoát" }]],
    ["Stop", [{ lang: "vi", text: "Dừng" }]],
  ]);
  const shop = await addProject(db, workspaceId, "Shop");
  expect(await importMemory(db, shop, { filename: file.name, text: file.text }, now)).toMatchObject(
    { saved: 3, skipped: {} },
  );
  await expect(exportMemory(db, project, 2)).rejects.toMatchObject({ status: 404 });
});

test("an import of several thousand entries fits the limits of one database statement", async () => {
  const { db, project } = await createProjectFixture();
  const units = Array.from(
    { length: 2200 },
    (_unused, index) => [`Text ${index}`, `Chữ ${index}`] as [string, string],
  );
  const text = memoryFile(...units);
  expect(await importMemory(db, project, { filename: "big.tmx", text }, now)).toEqual({
    saved: 2200,
    skipped: {},
  });
  expect((await listMemoryFiles(db, project))[0]?.entries).toBe(2200);
});

test("the notes for AI are kept per project and per language of the project", async () => {
  const { db, project } = await createProjectFixture();
  await saveProjectContext(db, project, { about: "A shop", notes: { vi: "Use bạn", ja: null } });
  expect(await readProjectContext(db, project)).toEqual({
    about: "A shop",
    notes: { vi: "Use bạn" },
  });
  await expect(
    saveProjectContext(db, project, { about: null, notes: { ko: "x" } }),
  ).rejects.toMatchObject({ status: 404 });
});
