import { bodyOfFile } from "@tessera/core/formats/file-body";
import { FORMAT_IDS, isFileFormatId } from "@tessera/core/formats/types";
import { writeLanguages } from "@tessera/core/formats/write-languages";
import { describe, expect, test } from "vitest";
import csvFile from "../../../../../packages/core/fixtures/csv/translations.csv?raw";
import xliffFile from "../../../../../packages/core/fixtures/xliff/messages.vi.xlf?raw";
import { createProjectFixture, later, now, programAt } from "../../../test/project-fixture";
import { exportFile, importFile, readEntriesOf, readStatus } from "../api-v1";
import type { Db } from "../platform";
import { exportProject } from "./file-export";
import { createProject, type Project } from "./projects";
import { listStrings } from "./strings";

const full = ["read", "write"] as const;
const none = new URLSearchParams();
const dryRun = new URLSearchParams({ dryRun: "1" });

const source = [
  { name: "home.title", text: "Welcome, {name}" },
  { name: "cart.empty", text: "Your cart is empty" },
];
const vi = [
  { name: "home.title", text: "Chào, {name}" },
  { name: "cart.empty", text: "Giỏ hàng trống" },
];

async function tilesOf(db: Db, project: Project) {
  const { rows } = await listStrings(db, project);
  return Object.fromEntries(
    rows.map(({ name, sourceText, tiles }) => [
      name,
      { source: sourceText, vi: tiles.vi?.text, status: tiles.vi?.status },
    ]),
  );
}

describe.each(FORMAT_IDS.filter((format) => !isFileFormatId(format)))("a %s project", (format) => {
  const fileOf = (lang: "en" | "vi") => {
    const entries = lang === "en" ? source : vi;
    const { data, losses } = writeLanguages(format, null, {
      sourceLang: "en",
      source,
      languages: [{ lang, entries }],
    });
    return { body: { filename: `file.${lang}`, ...bodyOfFile(toBytes(data)) }, losses };
  };
  const toBytes = (data: string | Uint8Array) =>
    typeof data === "string" ? new TextEncoder().encode(data) : data;

  test("takes its files and gives the same texts back", async () => {
    const { db, workspaceId } = await createProjectFixture();
    const project = await createProject(
      db,
      { workspaceId, name: "App", sourceLang: "en", fileFormat: format, languages: ["vi"] },
      now,
    );

    const sourceFile = fileOf("en");
    const kept = source.filter(({ name }) => !sourceFile.losses.some((loss) => loss.name === name));
    await importFile(
      db,
      project,
      { ...sourceFile.body, kind: "source" },
      none,
      full,
      programAt(now),
    );
    await importFile(
      db,
      project,
      { ...fileOf("vi").body, kind: "translation", lang: "vi", status: "approved" },
      none,
      full,
      programAt(later),
    );

    const tiles = await tilesOf(db, project);
    expect(Object.keys(tiles).sort()).toEqual(kept.map(({ name }) => name).sort());
    for (const { name, text } of kept) {
      const translated = vi.find((entry) => entry.name === name)?.text;
      expect(tiles[name]).toEqual({ source: text, vi: translated, status: "approved" });
    }

    const again = await importFile(
      db,
      project,
      { ...sourceFile.body, kind: "source" },
      dryRun,
      full,
      programAt(later),
    );
    expect(again).toMatchObject({
      preview: { added: { total: 0 }, changed: { total: 0 }, layoutChanged: false },
    });

    const [exported] = await exportProject(db, project, {
      languages: ["vi"],
      onlyApproved: true,
      missing: "omit",
    });
    expect(exported?.losses).toEqual([]);
    const answer = await importFile(
      db,
      project,
      {
        filename: exported?.name,
        ...bodyOfFile(toBytes(exported?.data ?? "")),
        kind: "translation",
        lang: "vi",
        status: "approved",
      },
      dryRun,
      full,
      programAt(later),
    );
    expect(answer).toMatchObject({
      preview: { added: { total: 0 }, changed: { total: 0 }, unchanged: kept.length },
    });
  });
});

const everyLanguage = (text: string, filename: string, format: string) => ({
  kind: "every-language",
  filename,
  text,
  format,
  status: "approved",
});

test("one file brings the source and every language the project has, and names the others", async () => {
  const { db, project } = await createProjectFixture(["ja"]);
  const file = everyLanguage(csvFile, "translations.csv", "csv");

  expect(await importFile(db, project, file, dryRun, full, programAt(now))).toMatchObject({
    preview: {
      kind: "every-language",
      source: { added: { total: 4 }, losses: { total: 0 } },
      translations: [],
      otherLanguages: ["vi"],
    },
  });
  expect((await listStrings(db, project)).rows).toEqual([]);
});

test("the preview of several languages counts the translations of keys the file itself adds", async () => {
  const { db, project } = await createProjectFixture();
  const file = everyLanguage(csvFile, "translations.csv", "csv");

  const preview = await importFile(db, project, file, dryRun, full, programAt(now));
  expect(preview).toMatchObject({
    preview: {
      source: { added: { total: 4 } },
      translations: [{ lang: "vi", added: { total: 3 }, unknown: { total: 0 } }],
      otherLanguages: [],
    },
  });
  expect(await importFile(db, project, file, none, full, programAt(now))).toMatchObject({
    result: {
      kind: "every-language",
      source: { added: 4 },
      translations: [{ lang: "vi", added: 3 }],
    },
  });

  const reworded = everyLanguage(csvFile.replace(";Checkout;", ";Pay;"), "translations.csv", "csv");
  const again = await importFile(db, project, reworded, dryRun, full, programAt(later));
  expect(again).toMatchObject({
    preview: {
      source: { changed: { total: 1 } },
      translations: [{ lang: "vi", statusOnly: { total: 1, items: ["checkout.title"] } }],
    },
  });
  expect(await importFile(db, project, reworded, none, full, programAt(later))).toMatchObject({
    result: { source: { changed: 1, sentBackToReview: 1 }, translations: [{ statusOnly: 1 }] },
  });
});

test("an XLIFF file keeps its notes as context, and the API gives the entries with it", async () => {
  const { db, project } = await createProjectFixture();
  await importFile(
    db,
    project,
    everyLanguage(xliffFile, "messages.vi.xlf", "xliff"),
    none,
    full,
    programAt(now),
  );

  const entries = (query: Record<string, string>) =>
    readEntriesOf(db, project, new URLSearchParams(query));
  const english = await entries({ lang: "en" });
  expect(english.lang).toBe("en");
  expect(english.entries).toContainEqual({
    name: "checkout.title",
    text: "Checkout",
    context: "Shown in the tab of the browser",
  });
  expect(await entries({ lang: "vi", approvedOnly: "1" })).toEqual({
    lang: "vi",
    entries: [
      { name: "checkout.title", text: "Thanh toán" },
      { name: "checkout.pay", text: "Trả {amount} & đóng" },
    ],
  });
  await expect(entries({ lang: "de" })).rejects.toMatchObject({ status: 400 });
  await expect(entries({ lang: "vi", namespace: "nope" })).rejects.toMatchObject({ status: 404 });
});

test("a project exports in another format than its own, and says what does not fit", async () => {
  const { db, project } = await createProjectFixture();
  const strings = { "cart.empty": "Your cart is empty", "not a key!": "Hello" };
  await importFile(
    db,
    project,
    { kind: "source", filename: "en.json", text: JSON.stringify(strings) },
    none,
    full,
    programAt(now),
  );
  const exported = (format: string) =>
    exportFile(db, project, new URLSearchParams({ lang: "en", format }));

  const android = await exported("android-xml");
  expect(android.name).toBe("values/strings.xml");
  expect(android.data).toContain("Your cart is empty");
  expect(android.losses.map((loss) => [loss.lang, loss.name, loss.effect])).toEqual([
    ["en", "not a key!", "left-out"],
  ]);
  expect((await exported("csv")).losses).toEqual([]);
  expect((await readStatus(db, project)).project.fileFormat).toBe("json-flat");
  await expect(exported("docx")).rejects.toMatchObject({ status: 400 });
});

test("one table holds every exported language", async () => {
  const { db, project } = await createProjectFixture();
  await importFile(db, project, everyLanguage(csvFile, "t.csv", "csv"), none, full, programAt(now));

  const files = await exportProject(db, project, {
    languages: ["en", "vi", "ja"],
    onlyApproved: false,
    missing: "empty",
    format: "csv",
  });
  expect(files.map(({ name }) => name)).toEqual(["translations.csv"]);
  expect(files[0]?.data).toContain("Thanh toán");
  expect(files[0]?.data).toContain("Checkout");
});

test("a file of another kind, a broken one and bytes that did not arrive are refused", async () => {
  const { db, project } = await createProjectFixture();
  const refused = (body: unknown, message: string) =>
    expect(importFile(db, project, body, none, full, programAt(now))).rejects.toMatchObject({
      status: 400,
      message: expect.stringContaining(message),
    });

  await refused(
    { ...everyLanguage("{}", "en.json", "json-flat") },
    "en.json holds one language, as every Flat JSON file does.",
  );
  await refused(
    { kind: "source", filename: "a.xlsx", format: "xlsx", base64: "AAAA" },
    "a.xlsx cannot be read.",
  );
  await refused(
    { kind: "source", filename: "a.xlsx", format: "xlsx", base64: "%%%" },
    "This file did not arrive whole.",
  );
  await refused(
    { kind: "source", filename: "s.resx", format: "resx", text: "<root><data" },
    "s.resx cannot be read.",
  );
});
