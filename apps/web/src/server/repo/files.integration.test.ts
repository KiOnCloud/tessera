import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import arbEn from "../../../../../packages/core/fixtures/arb/app_en.arb?raw";
import arbVi from "../../../../../packages/core/fixtures/arb/app_vi.arb?raw";
import flatEn from "../../../../../packages/core/fixtures/json-flat/en.json?raw";
import flatTabs from "../../../../../packages/core/fixtures/json-flat/tabs-crlf.json?raw";
import flatVi from "../../../../../packages/core/fixtures/json-flat/vi.json?raw";
import nestedEn from "../../../../../packages/core/fixtures/json-nested/en.json?raw";
import nestedJa from "../../../../../packages/core/fixtures/json-nested/ja.json?raw";
import { createProjectFixture, later, now } from "../../../test/project-fixture";
import { fileLayout, stringKey, translation, translationEvent } from "../db/schema";
import type { Db } from "../platform";
import { type ExportOptions, exportProject } from "./file-export";
import {
  applySourceImport,
  applyTranslationImport,
  previewSourceImport,
  previewTranslationImport,
} from "./files";
import { createProject, type Project } from "./projects";
import { getCoverage, getHistory, listStrings, updateSource } from "./strings";
import type { UploadedFile } from "./uploaded-file";

const en = (data = flatEn): UploadedFile => ({ filename: "en.json", data, format: "json-flat" });
const vi = (data = flatVi): UploadedFile => ({ filename: "vi.json", data, format: "json-flat" });
const keep = { deleteRemoved: false };
const everything: Omit<ExportOptions, "languages"> = { onlyApproved: false, missing: "empty" };
const approvedVi = { lang: "vi", status: "approved" } as const;

async function tileOf(db: Db, target: Project, name: string, lang: string) {
  const page = await listStrings(db, target, { search: name });
  return page.rows.find((row) => row.name === name)?.tiles[lang];
}

async function exported(db: Db, target: Project, lang: string, options = everything) {
  const [file] = await exportProject(db, target, { ...options, languages: [lang] });
  return file;
}

test("a preview writes nothing; applying creates the keys; the same file again changes nothing", async () => {
  const { db, project, actorId } = await createProjectFixture();

  expect(await previewSourceImport(db, project, en())).toMatchObject({
    kind: "source",
    filename: "en.json",
    format: "json-flat",
    reformatted: false,
    added: { total: 9 },
    changed: { total: 0 },
    removed: { total: 0 },
    layoutChanged: true,
  });
  expect((await previewSourceImport(db, project, en())).added.items.slice(0, 3)).toEqual([
    "order.ready_note",
    "checkout.pay",
    "home.greeting",
  ]);
  expect(await db.select().from(stringKey)).toEqual([]);

  expect(await applySourceImport(db, project, en(), keep, actorId, now)).toEqual({
    added: 9,
    changed: 0,
    contextChanged: 0,
    deleted: 0,
    sentBackToReview: 0,
    filledFromMemory: 0,
  });
  expect(await previewSourceImport(db, project, en())).toMatchObject({
    added: { total: 0, items: [] },
    changed: { total: 0 },
    removed: { total: 0 },
    unchanged: 9,
    layoutChanged: false,
  });
  expect(await applySourceImport(db, project, en(), keep, actorId, later)).toMatchObject({
    added: 0,
    changed: 0,
  });
});

test.each([
  ["flat JSON", "json-flat", "en.json", flatEn],
  ["flat JSON with tabs and Windows line endings", "json-flat", "en.json", flatTabs],
  ["nested JSON", "json-nested", "en.json", nestedEn],
  ["Flutter ARB", "arb", "app_en.arb", arbEn],
] as const)("%s comes back out byte for byte", async (_name, fileFormat, filename, text) => {
  const { db, workspaceId, actorId } = await createProjectFixture();
  const target = await createProject(
    db,
    { workspaceId, name: "App", sourceLang: "en", fileFormat, languages: ["vi"] },
    now,
  );

  await applySourceImport(
    db,
    target,
    { filename, data: text, format: fileFormat },
    keep,
    actorId,
    now,
  );

  expect(await exported(db, target, "en")).toMatchObject({ name: filename, data: text });
});

test("a changed source text sends its approved translations back to review, with history", async () => {
  const { db, project, actorId } = await createProjectFixture();
  await applySourceImport(db, project, en(), keep, actorId, now);
  await applyTranslationImport(db, project, vi(), approvedVi, actorId, now);
  const edited = en(flatEn.replace('"Pay {{amount}}"', '"Pay {{amount}} now"'));

  expect(await previewSourceImport(db, project, edited)).toMatchObject({
    added: { total: 0 },
    changed: {
      total: 1,
      items: [{ name: "checkout.pay", before: "Pay {{amount}}", after: "Pay {{amount}} now" }],
    },
    removed: { total: 0 },
    unchanged: 8,
  });
  expect(await tileOf(db, project, "checkout.pay", "vi")).toMatchObject({ status: "approved" });

  expect(await applySourceImport(db, project, edited, keep, actorId, later)).toMatchObject({
    changed: 1,
    sentBackToReview: 1,
    filledFromMemory: 0,
  });
  expect(await tileOf(db, project, "checkout.pay", "vi")).toMatchObject({
    status: "review",
    stale: true,
    text: "Thanh toán {{amount}}",
  });
  expect(await tileOf(db, project, "home.greeting", "vi")).toMatchObject({ status: "approved" });
  const [key] = await db.select().from(stringKey).where(eq(stringKey.name, "checkout.pay"));
  expect(
    (await getHistory(db, project, { keyId: key?.id ?? "", lang: "vi" })).map((event) => [
      event.status,
      event.origin,
    ]),
  ).toEqual([
    ["review", "import"],
    ["approved", "import"],
  ]);
  expect(await exported(db, project, "en")).toMatchObject({ name: "en.json", data: edited.data });
});

test("keys that left the file are listed, and deleted only when asked", async () => {
  const { db, project, actorId } = await createProjectFixture();
  await applySourceImport(db, project, en(), keep, actorId, now);
  const shorter = en('{\n  "checkout.pay": "Pay {{amount}}",\n  "new.key": "New"\n}\n');

  expect(await previewSourceImport(db, project, shorter)).toMatchObject({
    added: { total: 1, items: ["new.key"] },
    removed: { total: 8 },
    unchanged: 1,
  });
  expect(await applySourceImport(db, project, shorter, keep, actorId, now)).toMatchObject({
    added: 1,
    deleted: 0,
  });
  expect((await listStrings(db, project)).rows).toHaveLength(10);
  expect((await exported(db, project, "en"))?.data.toString().split("\n").slice(1, 5)).toEqual([
    '  "checkout.pay": "Pay {{amount}}",',
    '  "new.key": "New",',
    '  "order.ready_note": "Your order is ready for pickup at {{store}}.",',
    '  "home.greeting": "Good morning, {{name}}",',
  ]);
  expect(await previewSourceImport(db, project, shorter)).toMatchObject({ layoutChanged: false });

  expect(
    await applySourceImport(db, project, shorter, { deleteRemoved: true }, actorId, later),
  ).toMatchObject({ added: 0, deleted: 8 });
  expect((await listStrings(db, project)).rows.map((row) => row.name)).toEqual([
    "checkout.pay",
    "new.key",
  ]);
  expect(await exported(db, project, "en")).toMatchObject({ name: "en.json", data: shorter.data });

  expect(await previewSourceImport(db, project, en())).toMatchObject({
    added: { total: 8 },
    removed: { total: 1, items: ["new.key"] },
  });
});

test("translations imported for review become drafts marked as an import", async () => {
  const { db, project, actorId } = await createProjectFixture();
  await applySourceImport(db, project, en(), keep, actorId, now);
  const review = { lang: "vi", status: "review" } as const;
  const file = vi(flatVi.replace("\n}", ',\n  "cart.empty": "",\n  "other.app": "?"\n}'));

  expect(await previewTranslationImport(db, project, file, review)).toMatchObject({
    kind: "translation",
    lang: "vi",
    added: { total: 5 },
    changed: { total: 0 },
    unknown: { total: 1, items: ["other.app"] },
    blank: 1,
    unchanged: 0,
  });
  expect(await db.select().from(translation)).toEqual([]);

  expect(await applyTranslationImport(db, project, file, review, actorId, now)).toEqual({
    added: 5,
    changed: 0,
    statusOnly: 0,
    heldForReview: 0,
  });
  expect(await tileOf(db, project, "404", "vi")).toMatchObject({
    text: "Không tìm thấy trang đó.",
    status: "review",
    origin: "import",
    updatedBy: "Linh",
  });
  expect(await db.select().from(translationEvent)).toHaveLength(5);
  expect(await previewTranslationImport(db, project, file, review)).toMatchObject({
    added: { total: 0 },
    changed: { total: 0 },
    statusOnly: { total: 0 },
    unchanged: 5,
  });
});

test("translations imported as approved are approved, except those a check blocks", async () => {
  const { db, project, actorId } = await createProjectFixture();
  await applySourceImport(db, project, en(), keep, actorId, now);
  const broken = vi(flatVi.replace("Thanh toán {{amount}}", "Thanh toán"));

  expect(await previewTranslationImport(db, project, broken, approvedVi)).toMatchObject({
    added: { total: 5 },
    heldForReview: { total: 1, items: ["checkout.pay"] },
  });
  expect(await applyTranslationImport(db, project, broken, approvedVi, actorId, now)).toMatchObject(
    {
      added: 5,
      heldForReview: 1,
    },
  );
  expect(await tileOf(db, project, "checkout.pay", "vi")).toMatchObject({
    status: "review",
    origin: "import",
  });
  expect(await tileOf(db, project, "home.greeting", "vi")).toMatchObject({
    status: "approved",
    origin: "import",
  });
  expect((await getCoverage(db, project)).find((entry) => entry.lang === "vi")).toMatchObject({
    total: 9,
    approved: 4,
    review: 1,
    missing: 4,
  });

  expect(await applyTranslationImport(db, project, vi(), approvedVi, actorId, later)).toEqual({
    added: 0,
    changed: 1,
    statusOnly: 0,
    heldForReview: 0,
  });
  expect(await tileOf(db, project, "checkout.pay", "vi")).toMatchObject({
    text: "Thanh toán {{amount}}",
    status: "approved",
  });
});

test("an export follows its options for unapproved and missing translations", async () => {
  const { db, project, actorId } = await createProjectFixture();
  await applySourceImport(db, project, en(), keep, actorId, now);
  await applyTranslationImport(db, project, vi(), approvedVi, actorId, now);
  await applyTranslationImport(
    db,
    project,
    vi('{"quote": "Nói \\"kopi\\" như người bản xứ"}'),
    { lang: "vi", status: "review" },
    actorId,
    now,
  );

  expect(await exported(db, project, "vi", { onlyApproved: true, missing: "omit" })).toMatchObject({
    name: "vi.json",
    data: flatVi,
  });
  const everythingVi = await exported(db, project, "vi", { onlyApproved: false, missing: "omit" });
  expect(everythingVi?.data).toBe(
    flatVi.replace("\n}", ',\n  "quote": "Nói \\"kopi\\" như người bản xứ"\n}'),
  );
  const withEmpty = await exported(db, project, "vi", { onlyApproved: true, missing: "empty" });
  expect(withEmpty?.data).toContain('  "cart.items_one": "",\n');
  expect(withEmpty?.data).toContain('  "quote": ""\n}');

  const all = await exportProject(db, project, { ...everything, languages: ["en", "vi", "ja"] });
  expect(all.map((file) => file.name)).toEqual(["en.json", "vi.json", "ja.json"]);
  await expect(
    exportProject(db, project, { ...everything, languages: ["de"] }),
  ).rejects.toMatchObject({ status: 400, message: "de is not a language of Demo." });
});

test("an ARB project keeps its metadata, and translation files carry only their locale", async () => {
  const { db, workspaceId, actorId } = await createProjectFixture();
  const app = await createProject(
    db,
    { workspaceId, name: "App", sourceLang: "en", fileFormat: "arb", languages: ["vi", "pt-BR"] },
    now,
  );
  const template: UploadedFile = { filename: "app_en.arb", data: arbEn, format: "arb" };

  expect(await previewSourceImport(db, app, template)).toMatchObject({ locale: "en" });
  await applySourceImport(db, app, template, keep, actorId, now);
  const page = await listStrings(db, app);
  expect(page.rows.find((row) => row.name === "cartItems")?.context).toBe("Cart summary line");

  await applyTranslationImport(
    db,
    app,
    { filename: "app_vi.arb", data: arbVi, format: "arb" },
    approvedVi,
    actorId,
    now,
  );
  expect(await exported(db, app, "vi", { onlyApproved: true, missing: "omit" })).toMatchObject({
    name: "app_vi.arb",
    data: arbVi,
  });
  expect((await exported(db, app, "pt-BR", { onlyApproved: true, missing: "omit" }))?.data).toBe(
    '{\n  "@@locale": "pt_BR"\n}\n',
  );

  const cart = page.rows.find((row) => row.name === "cartItems");
  await updateSource(
    db,
    app,
    {
      keyId: cart?.id ?? "",
      sourceText: cart?.sourceText ?? "",
      context: "Line under the cart icon",
    },
    actorId,
    later,
  );
  expect((await exported(db, app, "en"))?.data).toBe(
    arbEn.replace("Cart summary line", "Line under the cart icon"),
  );
});

test("a file in another format than the project is imported, and the project keeps its own layout", async () => {
  const { db, workspaceId, actorId } = await createProjectFixture();
  const nested = await createProject(
    db,
    { workspaceId, name: "Web", sourceLang: "en", fileFormat: "json-nested", languages: ["ja"] },
    now,
  );
  await applySourceImport(
    db,
    nested,
    { filename: "en.json", data: nestedEn, format: "json-nested" },
    keep,
    actorId,
    now,
  );
  const [before] = await db
    .select({ layout: fileLayout.layout })
    .from(fileLayout)
    .where(eq(fileLayout.projectId, nested.id));

  const flat = en(
    [
      "{",
      '\t"order.ready_note": "Your order is ready for pickup at {{store}}.",',
      '\t"checkout.pay": "Pay {{amount}}",',
      '\t"checkout.errors.declined": "Your card was declined.",',
      '\t"checkout.errors.404": "This order no longer exists.",',
      '\t"home.greeting": "Good morning, {{name}}",',
      '\t"app_name": "Kopi Coffee"',
      "}",
      "",
    ].join("\n"),
  );
  expect(await previewSourceImport(db, nested, flat)).toMatchObject({
    format: "json-flat",
    exportsAs: "json-nested",
    changed: { total: 1 },
  });
  await applySourceImport(db, nested, flat, keep, actorId, later);

  const [after] = await db
    .select({ layout: fileLayout.layout })
    .from(fileLayout)
    .where(eq(fileLayout.projectId, nested.id));
  expect(after).toEqual(before);
  await applyTranslationImport(
    db,
    nested,
    { filename: "ja.json", data: nestedJa, format: "json-nested" },
    { lang: "ja", status: "approved" },
    actorId,
    later,
  );
  expect((await exported(db, nested, "ja", { onlyApproved: true, missing: "omit" }))?.data).toBe(
    nestedJa.replaceAll("    ", "  "),
  );
});

test("a broken file is refused with the place of the mistake", async () => {
  const { db, project } = await createProjectFixture();

  await expect(previewSourceImport(db, project, en('{\n  "a": "x",\n}'))).rejects.toMatchObject({
    status: 400,
    message: 'en.json cannot be read. Line 3, column 1: expected a key in quotes but found "}".',
  });
  await expect(previewSourceImport(db, project, en(nestedEn))).rejects.toMatchObject({
    status: 400,
    message:
      'en.json cannot be read. "order" holds a group of keys, which a flat file cannot have. Import this file as Nested JSON.',
  });
  await expect(
    previewTranslationImport(db, project, vi(), { lang: "de", status: "review" }),
  ).rejects.toMatchObject({ status: 400, message: "de is not a target language of Demo." });
});

test("5,000 keys and 5,000 translations are imported and exported", async () => {
  const { db, project, actorId } = await createProjectFixture(["vi"]);
  const names = Array.from({ length: 5000 }, (_, index) => `screen${index % 50}.label_${index}`);
  const fileOf = (word: string) =>
    `{\n${names.map((name, index) => `  "${name}": "${word} {{count}} #${index}"`).join(",\n")}\n}\n`;
  const sourceFile = en(fileOf("Item"));
  const translationFile = vi(fileOf("Món"));

  const started = Date.now();
  expect(await applySourceImport(db, project, sourceFile, keep, actorId, now)).toMatchObject({
    added: 5000,
  });
  const sourceDone = Date.now();
  expect(
    await applyTranslationImport(db, project, translationFile, approvedVi, actorId, now),
  ).toMatchObject({ added: 5000, heldForReview: 0 });
  const translationsDone = Date.now();
  const files = await exportProject(db, project, { ...everything, languages: ["en", "vi"] });
  const exportDone = Date.now();

  expect(files.map((file) => file.data)).toEqual([sourceFile.data, translationFile.data]);
  expect((await getCoverage(db, project))[0]).toMatchObject({ total: 5000, approved: 5000 });
  expect(await previewSourceImport(db, project, sourceFile)).toMatchObject({
    added: { total: 0 },
    unchanged: 5000,
    layoutChanged: false,
  });
  console.info(
    `5,000 keys: source import ${sourceDone - started}ms, translation import ${translationsDone - sourceDone}ms, export of two files ${exportDone - translationsDone}ms`,
  );
}, 120_000);
