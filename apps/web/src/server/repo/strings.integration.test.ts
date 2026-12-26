import { count } from "drizzle-orm";
import { expect, test } from "vitest";
import {
  addUser,
  addWorkspace,
  createProjectFixture,
  later,
  now,
} from "../../../test/project-fixture";
import { stringKey, translation, translationEvent } from "../db/schema";
import { seedDemoProject } from "../demo-project";
import { addProjectLanguage, createProject, removeProjectLanguage } from "./projects";
import {
  approveTranslation,
  createKey,
  createKeys,
  deleteKey,
  getCoverage,
  getHistory,
  getString,
  listStrings,
  saveTranslation,
  updateSource,
} from "./strings";

const allowed = { allowed: true };
const greeting = { name: "home.greeting", sourceText: "Hello, {name}" };

test("a new key has a missing tile in every language", async () => {
  const { db, project, actorId } = await createProjectFixture();

  await createKey(
    db,
    project,
    { ...greeting, context: "Home header", maxLength: 40 },
    actorId,
    now,
  );

  const page = await listStrings(db, project);
  expect(page.rows).toMatchObject([
    { name: "home.greeting", sourceText: "Hello, {name}", context: "Home header", maxLength: 40 },
  ]);
  expect(page.rows[0]?.tiles).toEqual({});
  expect(await getCoverage(db, project)).toEqual([
    { lang: "vi", total: 1, approved: 0, review: 0, missing: 1, percent: 0 },
    { lang: "ja", total: 1, approved: 0, review: 0, missing: 1, percent: 0 },
  ]);
});

test("a key name is unique in its project", async () => {
  const { db, project, actorId } = await createProjectFixture();
  await createKey(db, project, greeting, actorId, now);

  await expect(createKey(db, project, greeting, actorId, now)).rejects.toMatchObject({
    status: 409,
    message: "The key home.greeting already exists in this project.",
  });
});

test("saving a draft, then approving it, records who did each step", async () => {
  const { db, project, actorId } = await createProjectFixture();
  const reviewerId = await addUser(db, "Minh");
  const key = await createKey(db, project, greeting, actorId, now);
  const at = { keyId: key.id, lang: "vi" };

  await saveTranslation(db, project, { ...at, text: "Xin chào, {name}" }, actorId, now);
  await approveTranslation(db, project, at, allowed, reviewerId, later);

  const page = await listStrings(db, project);
  expect(page.rows[0]?.tiles).toEqual({
    vi: {
      text: "Xin chào, {name}",
      status: "approved",
      origin: "human",
      stale: false,
      updatedBy: "Minh",
    },
  });
  expect(await getHistory(db, project, at)).toMatchObject([
    { text: "Xin chào, {name}", status: "approved", actor: "Minh", at: later },
    { text: "Xin chào, {name}", status: "review", actor: "Linh", at: now },
  ]);
});

test("saving the same text twice records one event", async () => {
  const { db, project, actorId } = await createProjectFixture();
  const key = await createKey(db, project, greeting, actorId, now);
  const at = { keyId: key.id, lang: "vi" };

  await saveTranslation(db, project, { ...at, text: "Xin chào" }, actorId, now);
  await saveTranslation(db, project, { ...at, text: "Xin chào" }, actorId, later);

  expect(await getHistory(db, project, at)).toHaveLength(1);
});

test("an empty translation is refused and stores nothing", async () => {
  const { db, project, actorId } = await createProjectFixture();
  const key = await createKey(db, project, greeting, actorId, now);
  const at = { keyId: key.id, lang: "vi" };

  await expect(
    saveTranslation(db, project, { ...at, text: "  " }, actorId, now),
  ).rejects.toMatchObject({ status: 400, message: "A translation cannot be empty." });
  await expect(approveTranslation(db, project, at, allowed, actorId, now)).rejects.toMatchObject({
    status: 400,
    message: "An empty translation cannot be approved.",
  });
  expect(await db.select().from(translation)).toEqual([]);
  expect(await db.select().from(translationEvent)).toEqual([]);
});

test("approval is refused for a role that may not approve", async () => {
  const { db, project, actorId } = await createProjectFixture();
  const key = await createKey(db, project, greeting, actorId, now);
  const at = { keyId: key.id, lang: "vi", text: "Xin chào, {name}" };

  await expect(
    approveTranslation(db, project, at, { allowed: false }, actorId, now),
  ).rejects.toMatchObject({ status: 403 });
  expect(await db.select().from(translation)).toEqual([]);
});

test("a translation that drops a placeholder cannot be approved, typed or already saved", async () => {
  const { db, project, actorId } = await createProjectFixture();
  const key = await createKey(db, project, greeting, actorId, now);
  const at = { keyId: key.id, lang: "vi" };

  await expect(
    approveTranslation(db, project, { ...at, text: "Xin chào" }, allowed, actorId, now),
  ).rejects.toMatchObject({ status: 422, message: "Missing {name}." });
  expect(await db.select().from(translation)).toEqual([]);

  await saveTranslation(db, project, { ...at, text: "Xin chào, {ten}" }, actorId, now);
  await expect(approveTranslation(db, project, at, allowed, actorId, later)).rejects.toMatchObject({
    status: 422,
    message: "Missing {name}. Not in the source: {ten}.",
  });
  const page = await listStrings(db, project);
  expect(page.rows[0]?.tiles.vi).toMatchObject({ status: "review", text: "Xin chào, {ten}" });
  expect(await getHistory(db, project, at)).toHaveLength(1);

  await approveTranslation(
    db,
    project,
    { ...at, text: "Xin chào, {name}" },
    allowed,
    actorId,
    later,
  );
  expect((await listStrings(db, project)).rows[0]?.tiles.vi).toMatchObject({ status: "approved" });
});

test("a plural translation with broken syntax cannot be approved in an ARB project", async () => {
  const { db, workspaceId, actorId } = await createProjectFixture();
  const arb = await createProject(
    db,
    { workspaceId, name: "App", sourceLang: "en", fileFormat: "arb", languages: ["pl", "vi"] },
    now,
  );
  const key = await createKey(
    db,
    arb,
    { name: "cups", sourceText: "{count, plural, one {# cup} other {# cups}}" },
    actorId,
    now,
  );

  await expect(
    approveTranslation(
      db,
      arb,
      { keyId: key.id, lang: "vi", text: "{count, plural, one {# ly}}" },
      allowed,
      actorId,
      now,
    ),
  ).rejects.toMatchObject({
    status: 422,
    message: 'Every plural or select needs an "other" branch.',
  });
  await approveTranslation(
    db,
    arb,
    {
      keyId: key.id,
      lang: "pl",
      text: "{count, plural, one {# filiżanka} few {# filiżanki} many {# filiżanek} other {# filiżanki}}",
    },
    allowed,
    actorId,
    now,
  );
  await approveTranslation(
    db,
    arb,
    { keyId: key.id, lang: "vi", text: "{count, plural, other {# ly}}" },
    allowed,
    actorId,
    now,
  );
  expect((await getCoverage(db, arb)).map((entry) => entry.percent)).toEqual([100, 100]);
});

test("a language outside the project is refused", async () => {
  const { db, project, actorId } = await createProjectFixture();
  const key = await createKey(db, project, greeting, actorId, now);

  await expect(
    saveTranslation(db, project, { keyId: key.id, lang: "de", text: "Hallo" }, actorId, now),
  ).rejects.toMatchObject({ status: 400, message: "de is not a target language of Demo." });
});

test("changing the source sends every translation back to review as stale, in one write", async () => {
  const { db, workspaceId, project, actorId } = await createProjectFixture();
  const developerId = await addUser(db, "Dev");
  const key = await createKey(db, project, greeting, actorId, now);
  await approveTranslation(
    db,
    project,
    { keyId: key.id, lang: "vi", text: "Xin chào, {name}" },
    allowed,
    actorId,
    now,
  );
  await saveTranslation(
    db,
    project,
    { keyId: key.id, lang: "ja", text: "こんにちは、{name}さん" },
    actorId,
    now,
  );

  const result = await updateSource(
    db,
    workspaceId,
    { keyId: key.id, sourceText: "Good morning, {name}" },
    developerId,
    later,
  );

  expect(result.sentBackToReview).toBe(1);
  expect(result.key.sourceHash).not.toBe(key.sourceHash);
  const page = await listStrings(db, project);
  expect(page.rows[0]).toMatchObject({
    sourceText: "Good morning, {name}",
    tiles: {
      vi: { status: "review", stale: true, text: "Xin chào, {name}", updatedBy: "Linh" },
      ja: { status: "review", stale: true },
    },
  });
  for (const lang of ["vi", "ja"]) {
    expect((await getHistory(db, project, { keyId: key.id, lang }))[0]).toMatchObject({
      status: "review",
      actor: "Dev",
      at: later,
    });
  }
});

test("changing only the context leaves translations approved", async () => {
  const { db, workspaceId, project, actorId } = await createProjectFixture();
  const key = await createKey(db, project, greeting, actorId, now);
  const at = { keyId: key.id, lang: "vi" };
  await approveTranslation(db, project, { ...at, text: "Xin chào, {name}" }, allowed, actorId, now);

  const result = await updateSource(
    db,
    workspaceId,
    { keyId: key.id, sourceText: greeting.sourceText, context: "Home header", maxLength: 30 },
    actorId,
    later,
  );

  expect(result.sentBackToReview).toBe(0);
  const page = await listStrings(db, project);
  expect(page.rows[0]).toMatchObject({
    context: "Home header",
    maxLength: 30,
    tiles: { vi: { status: "approved", stale: false } },
  });
  expect(await getHistory(db, project, at)).toHaveLength(1);
});

test("saving or approving a stale tile again clears the stale flag", async () => {
  const { db, workspaceId, project, actorId } = await createProjectFixture();
  const key = await createKey(db, project, greeting, actorId, now);
  const at = { keyId: key.id, lang: "vi" };
  await approveTranslation(db, project, { ...at, text: "Xin chào, {name}" }, allowed, actorId, now);
  await updateSource(
    db,
    workspaceId,
    { keyId: key.id, sourceText: "Good morning, {name}" },
    actorId,
    now,
  );

  await approveTranslation(db, project, at, allowed, actorId, later);

  const page = await listStrings(db, project);
  expect(page.rows[0]?.tiles.vi).toMatchObject({ status: "approved", stale: false });
});

test("a deleted key leaves the list and the coverage, and its name can be used again", async () => {
  const { db, workspaceId, project, actorId } = await createProjectFixture();
  const key = await createKey(db, project, greeting, actorId, now);
  await approveTranslation(
    db,
    project,
    { keyId: key.id, lang: "vi", text: "Xin chào, {name}" },
    allowed,
    actorId,
    now,
  );

  await deleteKey(db, workspaceId, key.id, later);

  expect((await listStrings(db, project)).rows).toEqual([]);
  expect(await getCoverage(db, project)).toMatchObject([
    { lang: "vi", total: 0, approved: 0, percent: 0 },
    { lang: "ja", total: 0 },
  ]);
  await expect(deleteKey(db, workspaceId, key.id, later)).rejects.toMatchObject({ status: 404 });

  const restored = await createKey(
    db,
    project,
    { ...greeting, sourceText: "Good morning" },
    actorId,
    later,
  );
  expect(restored.id).toBe(key.id);
  const page = await listStrings(db, project);
  expect(page.rows[0]).toMatchObject({
    sourceText: "Good morning",
    tiles: { vi: { status: "review", stale: true } },
  });
});

test("a key of another workspace cannot be read or changed", async () => {
  const { db, project, actorId } = await createProjectFixture();
  const otherWorkspaceId = await addWorkspace(db, "Other");
  const otherProject = await createProject(
    db,
    {
      workspaceId: otherWorkspaceId,
      name: "Other",
      sourceLang: "en",
      fileFormat: "arb",
      languages: ["vi"],
    },
    now,
  );
  const key = await createKey(db, project, greeting, actorId, now);
  const at = { keyId: key.id, lang: "vi" };

  await expect(
    updateSource(db, otherWorkspaceId, { keyId: key.id, sourceText: "x" }, actorId, now),
  ).rejects.toMatchObject({ status: 404 });
  await expect(deleteKey(db, otherWorkspaceId, key.id, now)).rejects.toMatchObject({ status: 404 });
  await expect(
    saveTranslation(db, otherProject, { ...at, text: "x" }, actorId, now),
  ).rejects.toMatchObject({ status: 404 });
  await expect(
    approveTranslation(db, otherProject, { ...at, text: "x" }, allowed, actorId, now),
  ).rejects.toMatchObject({ status: 404 });
  await expect(getHistory(db, otherProject, at)).rejects.toMatchObject({ status: 404 });
  expect((await listStrings(db, otherProject)).rows).toEqual([]);
});

test("the demo project has the coverage shown in the design", async () => {
  const { db, workspaceId, actorId } = await createProjectFixture();

  const demo = await seedDemoProject(db, workspaceId, actorId, now);

  const coverage = await getCoverage(db, demo);
  expect(coverage.map((entry) => [entry.lang, entry.percent])).toEqual([
    ["vi", 50],
    ["ja", 33],
    ["de", 67],
    ["es", 17],
  ]);
  expect(coverage[0]).toEqual({
    lang: "vi",
    total: 6,
    approved: 3,
    review: 2,
    missing: 1,
    percent: 50,
  });
  const page = await listStrings(db, demo);
  const greetingRow = page.rows.find((row) => row.name === "home.greeting");
  expect(greetingRow).toMatchObject({
    sourceText: "Good morning, {name}",
    tiles: {
      ja: { text: "こんにちは、{name}さん", status: "review", stale: true },
      vi: { status: "approved", stale: false },
    },
  });
  expect(page.rows.find((row) => row.name === "checkout.pay")?.tiles.es).toMatchObject({
    status: "review",
    origin: "ai",
  });
});

test("the list filters by status within the chosen languages", async () => {
  const { db, workspaceId, actorId } = await createProjectFixture();
  const demo = await seedDemoProject(db, workspaceId, actorId, now);
  const names = async (query: Parameters<typeof listStrings>[2]) =>
    (await listStrings(db, demo, query)).rows.map((row) => row.name);

  expect(await names({ status: "missing", languages: ["de"] })).toEqual(["cart.empty"]);
  expect(await names({ status: "review", languages: ["vi"] })).toEqual([
    "club.join_title",
    "order.ready_note",
  ]);
  expect(await names({ status: "approved", languages: ["es"] })).toEqual(["home.greeting"]);
  expect(await names({ status: "missing" })).toEqual([
    "cart.empty",
    "club.join_title",
    "order.cancel_confirm",
    "order.ready_note",
  ]);
  expect(await names({ status: "review", languages: [] })).toEqual([]);
  expect(await names({ status: "review", languages: ["fr"] })).toEqual([]);
});

test("a filtered list still carries the tiles of every project language", async () => {
  const { db, workspaceId, actorId } = await createProjectFixture();
  const demo = await seedDemoProject(db, workspaceId, actorId, now);

  const page = await listStrings(db, demo, { status: "missing", languages: ["de"] });

  expect(page.rows.map((row) => row.name)).toEqual(["cart.empty"]);
  expect(page.rows[0]?.tiles).toMatchObject({
    vi: { text: "Giỏ hàng của bạn đang trống", status: "approved" },
    ja: { text: "カートは空です", status: "approved" },
  });
  expect(Object.keys(page.rows[0]?.tiles ?? {}).sort()).toEqual(["ja", "vi"]);
});

test("one key is read with its tiles, and not from another workspace or after it is deleted", async () => {
  const { db, project, actorId } = await createProjectFixture();
  const otherWorkspaceId = await addWorkspace(db, "Other");
  const otherProject = await createProject(
    db,
    {
      workspaceId: otherWorkspaceId,
      name: "Other",
      sourceLang: "en",
      fileFormat: "arb",
      languages: ["vi"],
    },
    now,
  );
  const key = await createKey(db, project, { ...greeting, context: "Home header" }, actorId, now);
  await saveTranslation(
    db,
    project,
    { keyId: key.id, lang: "vi", text: "Chào, {name}" },
    actorId,
    now,
  );

  expect(await getString(db, project, key.id)).toMatchObject({
    id: key.id,
    name: "home.greeting",
    sourceText: "Hello, {name}",
    context: "Home header",
    tiles: { vi: { text: "Chào, {name}", status: "review", stale: false } },
  });
  await expect(getString(db, otherProject, key.id)).rejects.toMatchObject({ status: 404 });

  await deleteKey(db, project.workspaceId, key.id, later);
  await expect(getString(db, project, key.id)).rejects.toMatchObject({ status: 404 });
});

test("the list searches key names, source text and translations", async () => {
  const { db, workspaceId, actorId } = await createProjectFixture();
  const demo = await seedDemoProject(db, workspaceId, actorId, now);
  const names = async (query: Parameters<typeof listStrings>[2]) =>
    (await listStrings(db, demo, query)).rows.map((row) => row.name);

  expect(await names({ search: "ORDER." })).toEqual(["order.cancel_confirm", "order.ready_note"]);
  expect(await names({ search: "your cart" })).toEqual(["cart.empty"]);
  expect(await names({ search: "Warenkorb" })).toEqual([]);
  expect(await names({ search: "bezahlen" })).toEqual(["checkout.pay"]);
  expect(await names({ search: "bezahlen", languages: ["vi"] })).toEqual([]);
  expect(await names({ search: "100%_" })).toEqual([]);
  expect(await names({ search: "order", status: "approved", languages: ["de"] })).toEqual([
    "order.cancel_confirm",
    "order.ready_note",
  ]);
});

test("a removed target language disappears from tiles and coverage, and returns when added again", async () => {
  const { db, workspaceId, actorId } = await createProjectFixture();
  const demo = await seedDemoProject(db, workspaceId, actorId, now);

  await removeProjectLanguage(db, demo, "ja");
  const withoutJa = { ...demo, languages: ["vi", "de", "es"] };
  expect((await getCoverage(db, withoutJa)).map((entry) => entry.lang)).toEqual(["vi", "de", "es"]);
  const page = await listStrings(db, withoutJa);
  expect(Object.keys(page.rows.find((row) => row.name === "checkout.pay")?.tiles ?? {})).toEqual(
    expect.not.arrayContaining(["ja"]),
  );

  await addProjectLanguage(db, withoutJa, "ja");
  const again = { ...demo, languages: ["vi", "de", "es", "ja"] };
  expect((await getCoverage(db, again)).find((entry) => entry.lang === "ja")?.percent).toBe(33);
});

test("5,000 keys are written in one batch and read back page by page", async () => {
  const { db, project } = await createProjectFixture();
  const keys = Array.from({ length: 5000 }, (_, index) => ({
    name: `screen.${String(index).padStart(4, "0")}.title`,
    sourceText: `Title number ${index} for {name}`,
    context: index % 2 === 0 ? "A screen title" : null,
  }));

  const writeStarted = performance.now();
  expect(await createKeys(db, project, keys)).toBe(5000);
  const writeMs = performance.now() - writeStarted;

  const [counted] = await db.select({ total: count() }).from(stringKey);
  expect(counted?.total).toBe(5000);

  const listStarted = performance.now();
  const first = await listStrings(db, project, { limit: 50 });
  const listMs = performance.now() - listStarted;
  expect(first.rows).toHaveLength(50);
  expect(first.rows[0]?.name).toBe("screen.0000.title");
  expect(first.nextCursor).toEqual({ name: "screen.0049.title", id: first.rows[49]?.id });

  const second = await listStrings(db, project, { limit: 50, cursor: first.nextCursor });
  expect(second.rows[0]?.name).toBe("screen.0050.title");

  const seen = new Set<string>();
  let cursor = null as Awaited<ReturnType<typeof listStrings>>["nextCursor"];
  let pages = 0;
  do {
    const page = await listStrings(db, project, { search: "number 49", cursor });
    for (const row of page.rows) seen.add(row.name);
    cursor = page.nextCursor;
    pages++;
  } while (cursor !== null);
  expect(seen.size).toBe(111);
  expect(pages).toBe(3);

  const missingStarted = performance.now();
  const missing = await listStrings(db, project, { status: "missing", limit: 50 });
  const filterMs = performance.now() - missingStarted;
  expect(missing.rows).toHaveLength(50);

  console.info(
    `5,000 keys: write ${Math.round(writeMs)}ms, first page ${Math.round(listMs)}ms, missing filter ${Math.round(filterMs)}ms`,
  );
  expect(listMs).toBeLessThan(2000);
}, 120_000);

test("a batch of keys with a repeated name writes nothing", async () => {
  const { db, project } = await createProjectFixture();

  await expect(createKeys(db, project, [greeting, greeting])).rejects.toMatchObject({
    status: 400,
  });
  await createKeys(db, project, [greeting]);
  await expect(
    createKeys(db, project, [{ name: "new.key", sourceText: "New" }, greeting]),
  ).rejects.toThrow();
  expect((await listStrings(db, project)).rows.map((row) => row.name)).toEqual(["home.greeting"]);
});
