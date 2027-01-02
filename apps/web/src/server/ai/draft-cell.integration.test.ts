import { expect, test } from "vitest";
import { createProjectFixture, later, now } from "../../../test/project-fixture";
import type { AiSettings } from "../platform/settings";
import { readUsage } from "../repo/ai-usage";
import { createTerm } from "../repo/glossary";
import { createProject, saveMemorySettings, saveProjectContext } from "../repo/projects";
import {
  approveTranslation,
  createKey,
  getHistory,
  getString,
  listMissingTiles,
  saveTranslation,
  updateSource,
} from "../repo/strings";
import { draftCell } from "./draft-cell";
import { type Recorded, refused, replay, sentDocument, translated } from "./recorded-claude";

const ai: AiSettings = {
  apiKey: "recorded-key",
  baseUrl: "https://claude.test",
  model: "claude-sonnet-5-6",
  monthlyTileLimit: null,
  secondReaders: [],
};
const greeting = { name: "home.greeting", sourceText: "Good morning, {{name}}" };
const month = "2026-03";

async function board(recorded: readonly Recorded[], settings: AiSettings = ai) {
  const fixture = await createProjectFixture();
  const key = await createKey(fixture.db, fixture.project, greeting, fixture.actorId, now);
  const { fetch, calls } = replay(recorded);
  const actor = { id: fixture.actorId, name: "Linh" };
  const draft = (keyId = key.id, lang = "vi", at = now) =>
    draftCell({ db: fixture.db, ai: settings, fetch }, fixture.project, { keyId, lang }, actor, at);
  return { ...fixture, key, calls, draft };
}

test("an AI draft is saved for review with its origin, one history entry and one tile of usage", async () => {
  const { db, project, workspaceId, key, draft } = await board([
    translated("Chào buổi sáng, {{name}}", { input: 410, output: 32 }),
  ]);

  expect(await draft()).toEqual({
    outcome: "saved",
    tile: {
      text: "Chào buổi sáng, {{name}}",
      status: "review",
      origin: "ai",
      stale: false,
      updatedBy: "Linh",
    },
  });
  expect((await getString(db, project, key.id)).tiles.vi).toMatchObject({
    status: "review",
    origin: "ai",
  });
  expect(await getHistory(db, project, { keyId: key.id, lang: "vi" })).toMatchObject([
    { text: "Chào buổi sáng, {{name}}", status: "review", origin: "ai", actor: "Linh" },
  ]);
  expect(await readUsage(db, workspaceId, month)).toEqual({
    tiles: 1,
    inputTokens: 410,
    outputTokens: 32,
  });
});

test("the request carries the glossary rules and up to three approved samples of the same language", async () => {
  const { db, project, actorId, calls, draft } = await board([translated("x {{name}}")]);
  await createTerm(db, project, {
    term: "morning",
    kind: "translate",
    caseSensitive: false,
    note: null,
    translations: { vi: "buổi sáng" },
  });
  for (const [index, name] of ["a", "b", "c", "d"].entries()) {
    const sample = await createKey(
      db,
      project,
      { name, sourceText: `Source ${name}` },
      actorId,
      now,
    );
    await approveTranslation(
      db,
      project,
      { keyId: sample.id, lang: "vi", text: `Bản dịch ${name}` },
      { allowed: true },
      actorId,
      new Date(now.getTime() + index * 1000),
    );
  }
  const draftOnly = await createKey(db, project, { name: "e", sourceText: "Draft" }, actorId, now);
  await saveTranslation(
    db,
    project,
    { keyId: draftOnly.id, lang: "vi", text: "Nháp" },
    actorId,
    now,
  );

  await draft();

  const document = sentDocument(calls[0]);
  expect(document.glossary).toEqual([
    { term: "morning", rule: "translate", translation: "buổi sáng" },
  ]);
  expect(document.approved_samples).toEqual([
    { source: "Source d", translation: "Bản dịch d" },
    { source: "Source c", translation: "Bản dịch c" },
    { source: "Source b", translation: "Bản dịch b" },
  ]);
});

test("a draft that fails the checks twice leaves the tile missing and still counts what it cost", async () => {
  const { db, project, workspaceId, key, draft } = await board([
    translated("Chào buổi sáng", { input: 400, output: 20 }),
    translated("Xin chào", { input: 450, output: 10 }),
  ]);

  expect(await draft()).toEqual({
    outcome: "rejected",
    reason: "The AI draft was not saved. Missing {{name}}.",
  });
  expect((await getString(db, project, key.id)).tiles).toEqual({});
  expect(await getHistory(db, project, { keyId: key.id, lang: "vi" })).toEqual([]);
  expect(await readUsage(db, workspaceId, month)).toEqual({
    tiles: 1,
    inputTokens: 850,
    outputTokens: 30,
  });
});

test("past the monthly limit nothing is sent and the refusal says why", async () => {
  const { db, workspaceId, key, calls, draft } = await board(
    [translated("Một {{name}}"), translated("Hai {{name}}")],
    { ...ai, monthlyTileLimit: 2, secondReaders: [] },
  );

  await draft(key.id, "vi");
  await draft(key.id, "ja");
  await expect(draft(key.id, "vi")).rejects.toMatchObject({
    status: 429,
    message:
      "This workspace has used all 2 AI drafts and readings for this month. The count starts again on the 1st.",
  });
  expect(calls).toHaveLength(2);
  expect((await readUsage(db, workspaceId, month)).tiles).toBe(2);
});

test("requests made at the same moment cannot pass the limit together", async () => {
  const { db, workspaceId, key, calls, draft } = await board(
    [translated("Một {{name}}"), translated("Hai {{name}}"), translated("Ba {{name}}")],
    { ...ai, monthlyTileLimit: 1, secondReaders: [] },
  );

  const results = await Promise.allSettled([draft(key.id, "vi"), draft(key.id, "ja")]);

  expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
  expect(calls).toHaveLength(1);
  expect((await readUsage(db, workspaceId, month)).tiles).toBe(1);
});

test("the count starts again in a new month", async () => {
  const { db, workspaceId, key, draft } = await board(
    [translated("Một {{name}}"), translated("Hai {{name}}")],
    { ...ai, monthlyTileLimit: 1, secondReaders: [] },
  );

  await draft(key.id, "vi", new Date("2026-03-31T23:00:00Z"));
  expect(await draft(key.id, "ja", new Date("2026-04-01T00:00:00Z"))).toMatchObject({
    outcome: "saved",
  });
  expect((await readUsage(db, workspaceId, "2026-04")).tiles).toBe(1);
});

test("a limit of zero turns AI drafting off for the workspace", async () => {
  const { calls, draft } = await board([], { ...ai, monthlyTileLimit: 0, secondReaders: [] });
  await expect(draft()).rejects.toMatchObject({ status: 429 });
  expect(calls).toHaveLength(0);
});

test("when the Claude API fails the tile is not counted and the key is not in the message", async () => {
  const { db, workspaceId, draft } = await board([refused(401, "authentication_error")]);

  const failure = await draft().catch((error: unknown) => error);

  expect(failure).toMatchObject({ status: 503 });
  expect(String(failure)).not.toContain("recorded-key");
  expect((await readUsage(db, workspaceId, month)).tiles).toBe(0);
});

test("without a key nothing is sent", async () => {
  const { calls, draft } = await board([], { ...ai, apiKey: undefined });
  await expect(draft()).rejects.toMatchObject({
    status: 503,
    message: "AI drafting is not set up on this server.",
  });
  expect(calls).toHaveLength(0);
});

test("an approved translation is not replaced by an AI draft", async () => {
  const { db, project, actorId, key, calls, draft } = await board([]);
  await approveTranslation(
    db,
    project,
    { keyId: key.id, lang: "vi", text: "Chào buổi sáng, {{name}}" },
    { allowed: true },
    actorId,
    now,
  );

  await expect(draft()).rejects.toMatchObject({ status: 409 });
  expect(calls).toHaveLength(0);
});

test("a draft waiting for review may be replaced by an AI draft", async () => {
  const { db, project, actorId, key, draft } = await board([translated("Chào, {{name}}")]);
  await saveTranslation(
    db,
    project,
    { keyId: key.id, lang: "vi", text: "Chao {{name}}" },
    actorId,
    now,
  );

  expect(await draft(key.id, "vi", later)).toMatchObject({
    outcome: "saved",
    tile: { text: "Chào, {{name}}", origin: "ai" },
  });
});

test("a language outside the project and a key of another project are refused before any request", async () => {
  const { calls, draft } = await board([]);
  const other = await board([]);

  await expect(draft(undefined, "de")).rejects.toMatchObject({ status: 400 });
  await expect(draft(other.key.id, "vi")).rejects.toMatchObject({ status: 404 });
  expect(calls).toHaveLength(0);
});

test("missing tiles are listed by key name for the asked languages, up to the limit", async () => {
  const { db, project, actorId, key } = await board([]);
  const cart = await createKey(
    db,
    project,
    { name: "cart.empty", sourceText: "Empty" },
    actorId,
    now,
  );
  await saveTranslation(db, project, { keyId: cart.id, lang: "vi", text: "Trống" }, actorId, now);

  expect(await listMissingTiles(db, project, ["vi", "ja"], 10)).toEqual([
    { keyId: cart.id, lang: "ja" },
    { keyId: key.id, lang: "vi" },
    { keyId: key.id, lang: "ja" },
  ]);
  expect(await listMissingTiles(db, project, ["ja"], 10)).toEqual([
    { keyId: cart.id, lang: "ja" },
    { keyId: key.id, lang: "ja" },
  ]);
  expect(await listMissingTiles(db, project, ["vi", "ja", "de"], 2)).toHaveLength(2);
  expect(await listMissingTiles(db, project, [], 10)).toEqual([]);
});

async function approvedKey(
  { db, project, actorId }: Pick<Awaited<ReturnType<typeof board>>, "db" | "project" | "actorId">,
  entry: { name: string; source: string; text: string },
  at = now,
) {
  const key = await createKey(
    db,
    project,
    { name: entry.name, sourceText: entry.source },
    actorId,
    now,
  );
  await approveTranslation(
    db,
    project,
    { keyId: key.id, lang: "vi", text: entry.text },
    { allowed: true },
    actorId,
    at,
  );
  return key;
}

test("the closest approved translations are sent, and nothing of a project that does not share", async () => {
  const started = await board([translated("Chào buổi tối, {{name}}")]);
  const { db, workspaceId, actorId, calls, draft } = started;
  await approvedKey(started, {
    name: "home.evening",
    source: "Good evening, {{name}}",
    text: "Buổi tối tốt lành, {{name}}",
  });
  await approvedKey(started, { name: "newest", source: "Your cart", text: "Giỏ hàng" }, later);
  const secret = await createProject(
    db,
    { workspaceId, name: "Secret", sourceLang: "en", fileFormat: "json-flat", languages: ["vi"] },
    now,
  );
  await saveMemorySettings(db, secret, { memoryFill: true, sharesMemory: true });
  await approvedKey(
    { db, actorId, project: secret },
    { name: "s", source: "Good morning, {{name}}!", text: "Văn bản của khách hàng khác {{name}}" },
  );

  await draft();

  expect(sentDocument(calls[0]).approved_samples).toEqual([
    { source: "Good evening, {{name}}", translation: "Buổi tối tốt lành, {{name}}" },
  ]);
  expect(JSON.stringify(calls[0]?.body)).not.toContain("khách hàng khác");
});

test("the request carries the notes of the project, nearby strings and what the text said before", async () => {
  const started = await board([translated("Chào buổi sáng, {{name}}")]);
  const { db, project, key, actorId, calls, draft } = started;
  await saveProjectContext(db, project, { about: "A bakery app", notes: { vi: "Use bạn" } });
  await approvedKey(started, { name: "home.title", source: "Fresh bread", text: "Bánh mì mới" });
  await saveTranslation(
    db,
    project,
    { keyId: key.id, lang: "vi", text: "Xin chào, {{name}}" },
    actorId,
    now,
  );
  for (const sourceText of ["Hello, {{name}}", "Good morning to you, {{name}}"]) {
    await updateSource(db, project, { keyId: key.id, sourceText }, actorId, now);
  }

  await draft();

  expect(sentDocument(calls[0])).toMatchObject({
    about_product: "A bakery app",
    language_note: "Use bạn",
    nearby_strings: [{ key: "home.title", source: "Fresh bread", translation: "Bánh mì mới" }],
    previous_version: { source: "Good morning, {{name}}", translation: "Xin chào, {{name}}" },
  });
});

test("a text that was approved before is reused without a request to Claude", async () => {
  const started = await board([translated("Xin chào, {{name}}")]);
  const { db, workspaceId, calls, draft } = started;
  await approvedKey(started, {
    name: "other.greeting",
    source: greeting.sourceText,
    text: "Chào buổi sáng, {{name}}",
  });

  expect(await draft()).toMatchObject({
    outcome: "saved",
    tile: { text: "Chào buổi sáng, {{name}}", status: "review", origin: "memory" },
  });
  expect(calls).toHaveLength(0);
  expect((await readUsage(db, workspaceId, month)).tiles).toBe(0);

  expect(await draft()).toMatchObject({ tile: { text: "Xin chào, {{name}}", origin: "ai" } });
  expect(calls).toHaveLength(1);
});
