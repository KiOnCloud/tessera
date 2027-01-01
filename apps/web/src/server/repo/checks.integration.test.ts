import { expect, test } from "vitest";
import { createProjectFixture, later, now } from "../../../test/project-fixture";
import { readFindings } from "../api-v1";
import type { Db } from "../platform";
import {
  type FindingRef,
  ignoreFinding,
  listFindings,
  listIgnored,
  reportFindingAgain,
} from "./checks";
import { createTerm } from "./glossary";
import { changeTiles, undoOperation } from "./operations";
import { type Project, requireProject, saveCheckSettings } from "./projects";
import { approveTranslation, createKey, createKeys, getString, saveTranslation } from "./strings";

const allowed = { allowed: true };

async function translated(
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
  const at = { keyId: key.id, lang: entry.lang ?? "vi" };
  await saveTranslation(db, project, { ...at, text: entry.text }, null, now);
  return at;
}

const findingsOf = async (db: Db, project: Project, languages = ["vi"]) =>
  (await listFindings(db, project, { languages, cursor: null })).findings.map(
    ({ key, check, level, fixable }) => [key, check, level, fixable],
  );

const reload = (db: Db, project: Project) => requireProject(db, project.workspaceId, project.slug);

test("findings name the translation, the check, its level and whether it can be fixed", async () => {
  const { db, project } = await createProjectFixture();
  await translated(db, project, { name: "a", source: "Save changes", text: "Lưu  thay đổi" });
  await translated(db, project, { name: "b", source: "Read <b>this</b>", text: "Đọc <b>này" });
  await translated(db, project, { name: "c", source: "Fine", text: "Tốt" });
  await translated(db, project, {
    name: "d",
    source: "Save changes",
    text: "保存  する",
    lang: "ja",
  });

  const page = await listFindings(db, project, { languages: ["vi"], cursor: null });
  expect(page).toMatchObject({ checked: 3, nextCursor: null });
  expect(page.findings).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        key: "a",
        lang: "vi",
        text: "Lưu  thay đổi",
        status: "review",
        check: "spacing",
        level: "warn",
        fixable: true,
      }),
      expect.objectContaining({ key: "b", check: "broken-tags", level: "error" }),
    ]),
  );
  expect(page.findings.some((finding) => finding.lang === "ja" || finding.key === "c")).toBe(false);
});

test("levels set for the project and overridden for a language decide what blocks approval", async () => {
  const { db, project } = await createProjectFixture();
  const vi = await translated(db, project, { name: "a", source: "Pay 5 now", text: "Trả ngay" });
  const ja = { keyId: vi.keyId, lang: "ja" };
  await saveTranslation(db, project, { ...ja, text: "今すぐ払う" }, null, now);
  await approveTranslation(db, project, vi, allowed, null, now);

  await saveCheckSettings(db, project, { lang: null, checks: { numbers: "error" } });
  await saveCheckSettings(db, project, { lang: "ja", checks: { numbers: "off" } });
  const strict = await reload(db, project);
  expect(strict).toMatchObject({
    checks: { numbers: "error" },
    languageChecks: { ja: { numbers: "off" } },
  });

  expect((await getString(db, strict, vi.keyId)).tiles.vi?.status).toBe("approved");
  expect(await findingsOf(db, strict, ["vi", "ja"])).toEqual([["a", "numbers", "error", false]]);
  await saveTranslation(db, strict, { ...vi, text: "Trả luôn" }, null, later);
  await expect(approveTranslation(db, strict, vi, allowed, null, later)).rejects.toMatchObject({
    status: 422,
  });
  await expect(approveTranslation(db, strict, ja, allowed, null, later)).resolves.toMatchObject({
    status: "approved",
  });
  await expect(saveCheckSettings(db, project, { lang: "ko", checks: {} })).rejects.toMatchObject({
    status: 400,
  });
});

test("a glossary rule that is an error blocks approval on the server too", async () => {
  const { db, project } = await createProjectFixture();
  await createTerm(db, project, {
    term: "Tessera",
    kind: "keep",
    caseSensitive: false,
    note: null,
    translations: {},
  });
  await saveCheckSettings(db, project, { lang: null, checks: { glossary: "error" } });
  const strict = await reload(db, project);
  const at = await translated(db, strict, { name: "a", source: "Open Tessera", text: "Mở" });
  await expect(approveTranslation(db, strict, at, allowed, null, now)).rejects.toMatchObject({
    status: 422,
  });
});

test("an ignored finding stays away until the text has another one or somebody reports it again", async () => {
  const { db, project, actorId } = await createProjectFixture();
  const at = await translated(db, project, { name: "a", source: "Pay 5 now", text: "Trả ngay" });
  const by = { actorId, mayIgnoreErrors: false, now };
  const [finding] = (await listFindings(db, project, { languages: ["vi"], cursor: null })).findings;
  const ref: FindingRef = { ...at, check: "numbers", detail: finding?.detail ?? "" };

  await ignoreFinding(db, project, ref, by);
  await ignoreFinding(db, project, ref, by).catch(() => undefined);
  expect(await findingsOf(db, project)).toEqual([]);
  expect(await listIgnored(db, project)).toMatchObject([
    { key: "a", lang: "vi", check: "numbers", by: "Linh" },
  ]);
  expect((await getString(db, project, at.keyId)).ignored).toEqual({
    vi: [{ check: "numbers", detail: ref.detail }],
  });

  await saveTranslation(db, project, { ...at, text: "Trả  ngay" }, null, later);
  expect(await findingsOf(db, project)).toEqual([["a", "spacing", "warn", true]]);
  await saveTranslation(db, project, { ...at, text: "Trả ngay" }, null, later);
  await reportFindingAgain(db, project, ref);
  expect(await findingsOf(db, project)).toEqual([["a", "numbers", "warn", false]]);
});

test("only a manager ignores an error, and placeholders are never ignored", async () => {
  const { db, project, actorId } = await createProjectFixture();
  const tags = await translated(db, project, {
    name: "a",
    source: "Hi <b>you</b>",
    text: "Chào <b>bạn",
  });
  const names = await translated(db, project, { name: "b", source: "Hi {{name}}", text: "Chào" });
  const { findings } = await listFindings(db, project, { languages: ["vi"], cursor: null });
  const detail = findings.find((finding) => finding.check === "broken-tags")?.detail ?? "";
  const translator = { actorId, mayIgnoreErrors: false, now };
  const ref: FindingRef = { ...tags, check: "broken-tags", detail };
  await expect(ignoreFinding(db, project, ref, translator)).rejects.toMatchObject({ status: 403 });
  await ignoreFinding(db, project, ref, { ...translator, mayIgnoreErrors: true });
  await expect(approveTranslation(db, project, tags, allowed, null, now)).resolves.toMatchObject({
    status: "approved",
  });
  await expect(
    ignoreFinding(
      db,
      project,
      { ...names, check: "placeholders", detail: "Missing {{name}}." },
      { ...translator, mayIgnoreErrors: true },
    ),
  ).rejects.toMatchObject({ status: 400 });
  await expect(
    ignoreFinding(db, project, { ...names, check: "numbers", detail: "7" }, translator),
  ).rejects.toMatchObject({ status: 409 });
});

test("fixing corrects what has one answer, sends approved text to review, and can be undone", async () => {
  const { db, project, actorId } = await createProjectFixture();
  const spaced = await translated(db, project, {
    name: "a",
    source: "Save changes",
    text: "Lưu  thay đổi",
  });
  await approveTranslation(db, project, spaced, allowed, actorId, now);
  await translated(db, project, { name: "b", source: "Fine", text: "Tốt" });
  const ref = { id: crypto.randomUUID(), actorId, now: later };
  const result = await changeTiles(
    db,
    project,
    {
      action: "fix",
      selection: { filter: {}, cursor: null },
      languages: ["vi"],
      checks: ["spacing"],
      dryRun: false,
    },
    ref,
  );
  expect(result).toMatchObject({ changed: 1, skipped: { "nothing-to-fix": 1 } });
  expect((await getString(db, project, spaced.keyId)).tiles.vi).toMatchObject({
    text: "Lưu thay đổi",
    status: "review",
  });
  await undoOperation(
    db,
    project,
    ref.id,
    { actorId, mayUndoOthers: false, mayTranslate: () => true },
    later,
  );
  expect((await getString(db, project, spaced.keyId)).tiles.vi).toMatchObject({
    text: "Lưu  thay đổi",
    status: "approved",
  });
});

test("the API pages through a project that is too large for one request", async () => {
  const { db, project } = await createProjectFixture(["vi"]);
  const names = Array.from(
    { length: 620 },
    (_unused, index) => `k${String(index).padStart(4, "0")}`,
  );
  await createKeys(
    db,
    project,
    names.map((name) => ({ name, sourceText: "Save  changes" })),
  );
  await changeTiles(
    db,
    project,
    {
      action: "copy-source",
      selection: { filter: {}, cursor: null },
      languages: ["vi"],
      dryRun: false,
    },
    { id: crypto.randomUUID(), actorId: null, now },
  );
  const first = await readFindings(db, project, new URLSearchParams());
  expect(first.checked).toBe(500);
  expect(first.nextCursor).not.toBeNull();
  const second = await readFindings(
    db,
    project,
    new URLSearchParams({ cursor: first.nextCursor ?? "", lang: "vi" }),
  );
  expect(second).toMatchObject({ checked: 0, nextCursor: null });
  await expect(
    readFindings(db, project, new URLSearchParams({ cursor: "{" })),
  ).rejects.toMatchObject({ status: 400 });
  await expect(
    readFindings(db, project, new URLSearchParams({ lang: "ko" })),
  ).rejects.toMatchObject({ status: 400 });
});
