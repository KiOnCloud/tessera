import { expect, test } from "vitest";
import { createProjectFixture, now } from "../../../test/project-fixture";
import type { AiSettings } from "../platform/settings";
import { readUsage } from "../repo/ai-usage";
import { listFindings } from "../repo/checks";
import { createTerm } from "../repo/glossary";
import { changeTiles } from "../repo/operations";
import { countUnread } from "../repo/readings";
import { createKey, getString, saveTranslation } from "../repo/strings";
import { proofreadPart } from "./proofread";
import {
  proofread,
  type Recorded,
  refused,
  replay,
  type SaidMistake,
  sentDocument,
  stopped,
} from "./recorded-claude";
import { usageMonth } from "./usage";

const found = (...mistakes: SaidMistake[]) => proofread(mistakes);
const spelling = (n: number, wrong: string, right: string): SaidMistake => ({
  n,
  wrong,
  right,
  kind: "spelling",
  why: "Wrong letter",
});

async function library(
  recorded: readonly Recorded[],
  texts: Readonly<Record<string, string>>,
  limit: number | null = null,
) {
  const fixture = await createProjectFixture(["vi", "ja"]);
  const { db, project, actorId, workspaceId } = fixture;
  const ai: AiSettings = {
    apiKey: "recorded-key",
    baseUrl: "https://claude.test",
    model: "claude-sonnet-5-6",
    monthlyTileLimit: limit,
    secondReaders: [],
  };
  const { fetch, calls } = replay(recorded);
  const write = (keyId: string, text: string, lang = "vi") =>
    saveTranslation(db, project, { keyId, lang, text, origin: "human" }, actorId, now);
  const ids: Record<string, string> = {};
  for (const [name, text] of Object.entries(texts)) {
    const key = await createKey(db, project, { name, sourceText: `Source ${name}` }, actorId, now);
    ids[name] = key.id;
    await write(key.id, text);
  }
  const idOf = (name: string) => {
    const id = ids[name];
    if (id === undefined) throw new Error(`no key ${name}`);
    return id;
  };
  return {
    ...fixture,
    calls,
    write,
    idOf,
    read: (skip = 0, languages: readonly string[] = ["vi", "ja"]) =>
      proofreadPart({ db, ai, fetch }, project, { languages, skip }, now),
    unread: () => countUnread(db, project, ["vi", "ja"]),
    used: async () => (await readUsage(db, workspaceId, usageMonth(now))).tiles,
    findings: async () =>
      (await listFindings(db, project, { languages: ["vi"], cursor: null })).findings,
  };
}

test("AI reads the texts, its findings join the others, and a text is not read twice", async () => {
  const { db, project, calls, read, unread, used, findings, idOf } = await library(
    [found(spelling(1, "hangf", "hàng"))],
    { "cart.title": "Giỏ hangf", "home.title": "Trang chủ" },
  );
  expect(await unread()).toBe(2);

  expect(await read()).toEqual({ read: 2, mistakes: 1, notRead: 0, left: 0 });

  expect(calls).toHaveLength(1);
  expect(sentDocument(calls[0])).toMatchObject({
    language: { code: "vi" },
    passages: [
      { n: 1, text: "Giỏ hangf", source: "Source cart.title" },
      { n: 2, text: "Trang chủ", source: "Source home.title" },
    ],
  });
  expect(await used()).toBe(2);
  expect(await findings()).toMatchObject([
    {
      key: "cart.title",
      check: "spelling",
      level: "warn",
      fixable: true,
      message: '"hangf" should be "hàng": Wrong letter.',
    },
  ]);
  expect((await getString(db, project, idOf("cart.title"))).readings.vi?.mistakes).toHaveLength(1);

  expect(await read()).toEqual({ read: 0, mistakes: 0, notRead: 0, left: 0 });
  expect(calls).toHaveLength(1);
});

test("what AI found can be corrected in bulk", async () => {
  const { db, project, actorId, read, idOf, findings } = await library(
    [found(spelling(1, "hangf", "hàng"))],
    { "cart.title": "Giỏ hangf" },
  );
  await read();
  const result = await changeTiles(
    db,
    project,
    {
      action: "fix",
      selection: { keyIds: [idOf("cart.title")] },
      languages: ["vi"],
      checks: ["spelling"],
      dryRun: false,
    },
    { id: crypto.randomUUID(), actorId, now },
  );
  expect(result.changed).toBe(1);
  expect((await getString(db, project, idOf("cart.title"))).tiles.vi?.text).toBe("Giỏ hàng");
  expect(await findings()).toEqual([]);
});

test("a text that changed is read again, and only that one", async () => {
  const { calls, read, unread, write, idOf, used } = await library([found(), found()], {
    a: "Một",
    b: "Hai",
  });
  await read();
  await write(idOf("b"), "Số hai");
  expect(await unread()).toBe(1);
  await read();
  expect(sentDocument(calls[1])).toMatchObject({ passages: [{ text: "Số hai" }] });
  expect(await used()).toBe(3);
});

test("a text without words is counted as read without asking or paying", async () => {
  const { read, unread, calls, used } = await library([], { a: "{{name}}: 20%" });
  expect(await read()).toEqual({ read: 1, mistakes: 0, notRead: 0, left: 0 });
  expect(await unread()).toBe(0);
  expect(calls).toHaveLength(0);
  expect(await used()).toBe(0);
});

test("at the monthly limit no request leaves the server", async () => {
  const { read, calls, used, unread } = await library([found()], { a: "Một", b: "Hai" }, 1);
  expect(await read()).toEqual({ read: 1, mistakes: 0, notRead: 0, left: 1 });
  await expect(read()).rejects.toMatchObject({ status: 429 });
  expect(calls).toHaveLength(1);
  expect(await used()).toBe(1);
  expect(await unread()).toBe(1);
});

test("a failure of Claude costs nothing and loses nothing", async () => {
  const { read, used, unread } = await library([refused(401, "authentication_error")], {
    a: "Một",
  });
  await expect(read()).rejects.toMatchObject({ status: 503 });
  expect(await used()).toBe(0);
  expect(await unread()).toBe(1);
});

test("when Claude will not read a group, each text is tried alone and the rest goes on", async () => {
  const { read, calls, unread } = await library(
    [stopped("refusal"), found(), stopped("refusal"), found()],
    { a: "Một", b: "Hai", c: "Ba" },
  );
  expect(await read()).toEqual({ read: 2, mistakes: 0, notRead: 1, left: 0 });
  expect(calls).toHaveLength(4);
  expect(await unread()).toBe(1);
  expect(await read(1)).toEqual({ read: 0, mistakes: 0, notRead: 0, left: 0 });
});

test("languages are read in requests of their own, and only the ones that were asked for", async () => {
  const { read, calls, write, idOf, unread } = await library([found(), found()], { a: "Một" });
  await write(idOf("a"), "一つ", "ja");
  expect(await read(0, ["ja"])).toMatchObject({ read: 1, left: 0 });
  expect(sentDocument(calls[0])).toMatchObject({ language: { code: "ja" } });
  expect(await unread()).toBe(1);
  await read();
  expect(calls).toHaveLength(2);
});

test("AI is told which terms to leave alone", async () => {
  const { db, project, read, calls } = await library([found()], { a: "Mở Tessera" });
  await createTerm(db, project, {
    term: "Tessera",
    kind: "keep",
    caseSensitive: false,
    note: null,
    translations: {},
  });
  await read();
  expect(sentDocument(calls[0])).toMatchObject({ keep: ["Tessera"] });
});

test("more texts than fit are read part by part", async () => {
  const texts = Object.fromEntries(
    Array.from({ length: 50 }, (_, index) => [`k${100 + index}`, `Chữ số ${index}`]),
  );
  const { read, unread } = await library(
    Array.from({ length: 6 }, () => found()),
    texts,
  );
  const first = await read();
  expect(first).toMatchObject({ read: 36, left: 14 });
  expect(await read()).toMatchObject({ read: 14, left: 0 });
  expect(await unread()).toBe(0);
});
