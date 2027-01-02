import { expect, test } from "vitest";
import { createProjectFixture, now } from "../../../test/project-fixture";
import type { SecondReader } from "../ai-vendors";
import type { AiSettings } from "../platform/settings";
import { readModelUsage, readUsage, saveOtherVendorsAllowed } from "../repo/ai-usage";
import { addMissingTranslation, createKey, getHistory } from "../repo/strings";
import { hashSource } from "../source-hash";
import { draftCell, draftMissingTile } from "./draft-cell";
import {
  geminiSaid,
  openAiRefused,
  openAiSaid,
  type Recorded,
  refused,
  replay,
  translated,
} from "./recorded-claude";

const openai: SecondReader = {
  vendor: "openai",
  model: "second-model",
  apiKey: "recorded-openai-key",
  baseUrl: "https://openai.test",
};
const google: SecondReader = {
  vendor: "google",
  model: "third-model",
  apiKey: "recorded-gemini-key",
  baseUrl: "https://gemini.test",
};
const DRAFT = "Chào buổi sáng, {{name}}";
const BETTER = "Chúc {{name}} buổi sáng tốt lành";
const month = "2026-03";

async function board(
  recorded: readonly Recorded[],
  { readers = [openai], allowed = true }: { readers?: SecondReader[]; allowed?: boolean } = {},
) {
  const fixture = await createProjectFixture();
  const { db, project, actorId, workspaceId } = fixture;
  await saveOtherVendorsAllowed(db, workspaceId, allowed);
  const key = await createKey(
    db,
    project,
    { name: "home.greeting", sourceText: "Good morning, {{name}}", maxLength: 40 },
    actorId,
    now,
  );
  const { fetch, calls } = replay(recorded);
  const ai: AiSettings = {
    apiKey: "recorded-key",
    baseUrl: "https://claude.test",
    model: "first-model",
    monthlyTileLimit: 1,
    secondReaders: readers,
  };
  const tile = { keyId: key.id, lang: "vi" };
  return {
    ...fixture,
    tile,
    hosts: () => calls.map(({ url }) => new URL(url).host),
    calls,
    draft: () => draftCell({ db, ai, fetch }, project, tile, { id: actorId, name: "Linh" }, now),
    draftAlone: () => draftMissingTile({ db, ai, fetch }, project, tile, now),
    lastWord: async () => {
      const [last] = await getHistory(db, project, tile);
      return last && { text: last.text, model: last.model };
    },
  };
}

test("another model may change the draft, and has its name in the history and in the usage", async () => {
  const { db, workspaceId, calls, draft, lastWord } = await board([
    translated(DRAFT, { input: 400, output: 30 }),
    openAiSaid(BETTER),
  ]);

  expect(await draft()).toMatchObject({
    outcome: "saved",
    tile: { text: BETTER, status: "review", origin: "ai" },
  });
  expect(await lastWord()).toEqual({ text: BETTER, model: "second-model" });
  expect(await readUsage(db, workspaceId, month)).toEqual({
    tiles: 1,
    inputTokens: 900,
    outputTokens: 120,
  });
  expect(await readModelUsage(db, workspaceId, month)).toEqual([
    { vendor: "anthropic", model: "first-model", inputTokens: 400, outputTokens: 30 },
    { vendor: "openai", model: "second-model", inputTokens: 500, outputTokens: 90 },
  ]);

  const second = calls[1];
  expect(second?.url).toBe("https://openai.test/v1/responses");
  expect(second?.headers.get("authorization")).toBe("Bearer recorded-openai-key");
  expect(second?.body).toMatchObject({ model: "second-model", store: false });
  expect(JSON.parse(String(second?.body.input))).toMatchObject({
    source: "Good morning, {{name}}",
    max_length: 40,
    first_draft: DRAFT,
  });
});

test("without the consent of the workspace, and without models in the settings, only Claude is asked", async () => {
  for (const options of [{ allowed: false }, { readers: [] }]) {
    const { hosts, draft, lastWord } = await board([translated(DRAFT)], options);
    await draft();
    expect(hosts()).toEqual(["claude.test"]);
    expect(await lastWord()).toEqual({ text: DRAFT, model: "first-model" });
  }
});

test.each([
  ["an error", refused(500, "server_error"), ["anthropic"]],
  ["a refusal", openAiRefused(), ["anthropic", "openai"]],
  ["an answer that was cut off", openAiSaid(BETTER, "incomplete"), ["anthropic", "openai"]],
  ["an empty text", openAiSaid(" "), ["anthropic", "openai"]],
  ["a lost placeholder", openAiSaid("Chúc buổi sáng"), ["anthropic", "openai"]],
  [
    "a text over the limit",
    openAiSaid(`${BETTER}, và một ngày thật nhiều niềm vui`),
    ["anthropic", "openai"],
  ],
])("the draft of Claude stays after %s", async (_, answer, paid) => {
  const { db, workspaceId, hosts, draft, lastWord } = await board([translated(DRAFT), answer]);
  expect(await draft()).toMatchObject({ outcome: "saved", tile: { text: DRAFT } });
  expect(hosts()).toEqual(["claude.test", "openai.test"]);
  expect(await lastWord()).toEqual({ text: DRAFT, model: "first-model" });
  const usage = await readModelUsage(db, workspaceId, month);
  expect(usage.map(({ vendor }) => vendor)).toEqual(paid);
});

test("the next model is asked when one gives no answer, and not after one that did", async () => {
  const both = { readers: [openai, google] };
  const { calls, draft, lastWord } = await board(
    [translated(DRAFT), refused(429, "busy"), geminiSaid(BETTER)],
    both,
  );
  await draft();
  expect(await lastWord()).toEqual({ text: BETTER, model: "third-model" });
  const third = calls[2];
  expect(third?.url).toBe("https://gemini.test/v1beta/models/third-model:generateContent");
  expect(third?.headers.get("x-goog-api-key")).toBe("recorded-gemini-key");

  const answered = await board([translated(DRAFT), openAiSaid("Chúc buổi sáng")], both);
  await answered.draft();
  expect(answered.hosts()).toEqual(["claude.test", "openai.test"]);
});

test("another Claude model can have the last word", async () => {
  const claude: SecondReader = {
    vendor: "anthropic",
    model: "larger-model",
    apiKey: "recorded-key",
    baseUrl: "https://claude.test",
  };
  const { draft, lastWord } = await board([translated(DRAFT), translated(BETTER)], {
    readers: [claude],
  });
  await draft();
  expect(await lastWord()).toEqual({ text: BETTER, model: "larger-model" });
});

test("a draft that fails the checks gets no second look", async () => {
  const { hosts, draft } = await board([translated("Chào"), translated("Xin chào")]);
  expect(await draft()).toMatchObject({ outcome: "rejected" });
  expect(hosts()).toEqual(["claude.test", "claude.test"]);
});

test("drafts that are made by themselves get the second look too", async () => {
  const { draftAlone, lastWord } = await board([translated(DRAFT), openAiSaid(BETTER)]);
  expect(await draftAlone()).toBe("saved");
  expect(await lastWord()).toEqual({ text: BETTER, model: "second-model" });
});

test("a text from the translation memory names no model", async () => {
  const { db, project, tile, lastWord } = await board([]);
  const sourceHash = await hashSource("Good morning, {{name}}");
  const text = { ...tile, text: DRAFT, origin: "memory" as const, model: null, sourceHash };
  expect(await addMissingTranslation(db, project, text, now)).toBe(true);
  expect(await lastWord()).toEqual({ text: DRAFT, model: null });
});
