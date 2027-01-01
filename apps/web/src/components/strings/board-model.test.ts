import { expect, test } from "vitest";
import { textIn } from "~/i18n/text";
import type { Coverage, StringRow, Tile } from "~/server/repo/strings";
import {
  approvedCount,
  boardCounts,
  boardQuery,
  coverageWithMove,
  defaultLanguages,
  fillOffer,
  fillSummary,
  languageTone,
  matchesStatus,
  nextReviewTile,
  pagesWithTile,
  readBoardSearch,
  resolveView,
  shouldVirtualize,
  statusLine,
  tileLabel,
  toggleLanguage,
  toSearch,
} from "./board-model";
import { languageName } from "./language-name";

const t = textIn("en");

const languages = ["vi", "ja", "de", "es", "fr"];
const defaults = ["vi", "ja", "de", "es"];

const tile = (over: Partial<Tile> = {}): Tile => ({
  text: "Xin chào",
  status: "review",
  origin: "human",
  stale: false,
  updatedBy: "Linh Nguyen",
  ...over,
});

const row = (id: string, tiles: Record<string, Tile>): StringRow => ({
  id,
  namespace: "default",
  name: `key.${id}`,
  sourceText: "Hello",
  context: null,
  maxLength: null,
  tags: [],
  tiles,
  ignored: {},
  readings: {},
  openThreads: {},
});

const coverage = (lang: string, approved: number, review: number, total: number): Coverage => ({
  lang,
  total,
  approved,
  review,
  missing: total - approved - review,
  percent: total === 0 ? 0 : Math.round((approved / total) * 100),
});

test("search parameters are read as text, and a tile needs both its key and its language", () => {
  expect(
    readBoardSearch({ langs: "vi,ja", status: "review", q: 404, key: "k1", lang: "vi" }),
  ).toEqual({ langs: "vi,ja", status: "review", q: "404", key: "k1", lang: "vi" });
  expect(readBoardSearch({ status: "done", q: "", key: "k1", langs: ["vi"] })).toEqual({});
});

test("a translator starts with the languages assigned to them, anyone else with the first four", () => {
  expect(defaultLanguages(languages, [])).toEqual(defaults);
  expect(defaultLanguages(languages, ["fr", "ko", "ja"])).toEqual(["ja", "fr"]);
  expect(defaultLanguages(languages, ["ko"])).toEqual(defaults);
});

test("a link restores the languages, filter, search and selected tile it names", () => {
  const view = resolveView(
    { langs: "de,vi,xx", status: "missing", q: "pay", tags: "ios,-old", key: "k1", lang: "de" },
    languages,
    defaults,
  );
  expect(view).toEqual({
    shown: ["vi", "de"],
    status: "missing",
    search: "pay",
    tags: "ios,-old",
    namespace: null,
    openComments: false,
    selected: { keyId: "k1", lang: "de" },
  });
  expect(toSearch(view, defaults)).toEqual({
    langs: "vi,de",
    status: "missing",
    q: "pay",
    tags: "ios,-old",
    key: "k1",
    lang: "de",
  });
  expect(resolveView(toSearch(view, defaults), languages, defaults)).toEqual(view);
});

test("an empty link shows the default view and writes nothing back", () => {
  const view = resolveView({}, languages, defaults);
  expect(view).toEqual({
    shown: defaults,
    status: null,
    search: "",
    tags: "",
    namespace: null,
    openComments: false,
    selected: null,
  });
  expect(toSearch(view, defaults)).toEqual({});
  expect(resolveView({ langs: "xx" }, languages, defaults).shown).toEqual(defaults);
  expect(resolveView({ key: "k1", lang: "fr" }, languages, defaults).selected).toBeNull();
});

test("the list is filtered by status only in the languages shown, and searched everywhere", () => {
  const view = resolveView({ langs: "vi,ja" }, languages, defaults);
  expect(boardQuery(view)).toEqual({});
  expect(boardQuery({ ...view, search: " pay " })).toEqual({ search: "pay" });
  expect(boardQuery({ ...view, status: "review" })).toEqual({
    status: "review",
    languages: ["vi", "ja"],
  });
  expect(boardQuery({ ...view, openComments: true })).toEqual({
    comments: "open",
    languages: ["vi", "ja"],
  });
});

test("a link to a comment opens its thread, and the filter for open comments is kept", () => {
  const link = { key: "k1", lang: "vi", thread: "c1", comments: "open" };
  expect(readBoardSearch(link)).toEqual(link);
  expect(readBoardSearch({ thread: "c1", comments: "all" })).toEqual({});
  const view = resolveView({ comments: "open" }, languages, defaults);
  expect(view.openComments).toBe(true);
  expect(toSearch(view, defaults)).toEqual({ comments: "open" });
});

test("hiding a language keeps project order, keeps one language, and closes its tile", () => {
  const view = resolveView({ langs: "vi,de", key: "k1", lang: "de" }, languages, defaults);
  expect(toggleLanguage(view, "ja", languages).shown).toEqual(["vi", "ja", "de"]);
  const withoutDe = toggleLanguage(view, "de", languages);
  expect(withoutDe).toMatchObject({ shown: ["vi"], selected: null });
  expect(toggleLanguage(withoutDe, "vi", languages)).toBe(withoutDe);
});

test("a row matches a status when a shown language has a tile in it", () => {
  const mixed = row("1", { vi: tile({ status: "approved" }), ja: tile(), de: tile({ text: " " }) });
  expect(matchesStatus(mixed, null, ["vi"])).toBe(true);
  expect(matchesStatus(mixed, "approved", ["vi", "ja"])).toBe(true);
  expect(matchesStatus(mixed, "approved", ["ja", "de"])).toBe(false);
  expect(matchesStatus(mixed, "missing", ["de"])).toBe(true);
  expect(matchesStatus(mixed, "missing", ["es"])).toBe(true);
  expect(matchesStatus(mixed, "review", ["vi"])).toBe(false);
});

test("the header counts tiles of the languages shown", () => {
  const all = [coverage("vi", 3, 1, 6), coverage("ja", 2, 2, 6), coverage("de", 6, 0, 6)];
  expect(boardCounts(all, ["vi", "ja"])).toEqual({ approved: 5, review: 3, missing: 4, total: 12 });
  expect(boardCounts(all, [])).toEqual({ approved: 0, review: 0, missing: 0, total: 0 });
});

test("the next tile to review follows reading order, wraps, and skips languages one may not translate", () => {
  const rows = [
    row("1", { vi: tile(), ja: tile() }),
    row("2", { vi: tile({ status: "approved" }), ja: tile() }),
    row("3", { vi: tile() }),
  ];
  const shown = ["vi", "ja"];
  expect(nextReviewTile(rows, shown, shown, { keyId: "1", lang: "vi" })).toEqual({
    keyId: "1",
    lang: "ja",
  });
  expect(nextReviewTile(rows, shown, ["vi"], { keyId: "1", lang: "vi" })).toEqual({
    keyId: "3",
    lang: "vi",
  });
  expect(nextReviewTile(rows, shown, ["vi"], { keyId: "3", lang: "vi" })).toEqual({
    keyId: "1",
    lang: "vi",
  });
  expect(nextReviewTile(rows, ["vi"], ["vi"], { keyId: "9", lang: "vi" })).toEqual({
    keyId: "3",
    lang: "vi",
  });
  expect(
    nextReviewTile([row("1", { vi: tile() })], ["vi"], ["vi"], { keyId: "1", lang: "vi" }),
  ).toBeNull();
});

test("a changed tile replaces only its own row, and coverage moves one tile between statuses", () => {
  const first = { rows: [row("1", {}), row("2", {})], nextCursor: null };
  const second = { rows: [row("3", {})], nextCursor: null };
  const approved = tile({ status: "approved" });
  const pages = pagesWithTile([first, second], { keyId: "2", lang: "vi" }, approved);
  expect(pages[0]?.rows[1]?.tiles).toEqual({ vi: approved });
  expect(pages[0]?.rows[0]).toBe(first.rows[0]);
  expect(pages[1]).toBe(second);
  expect(pagesWithTile(pages, { keyId: "2", lang: "vi" }, null)[0]?.rows[1]?.tiles).toEqual({});

  const moved = coverageWithMove(
    [coverage("vi", 1, 1, 4), coverage("ja", 0, 0, 4)],
    "vi",
    "review",
    "approved",
  );
  expect(moved).toEqual([coverage("vi", 2, 0, 4), coverage("ja", 0, 0, 4)]);
  expect(coverageWithMove(moved, "vi", "approved", "approved")).toEqual(moved);
});

test("a tile says where its text came from", () => {
  expect(tileLabel(t, null)).toBe("Missing");
  expect(tileLabel(t, tile({ text: "" }))).toBe("Missing");
  expect(tileLabel(t, tile({ status: "approved", origin: "ai" }))).toBe("Approved");
  expect(tileLabel(t, tile({ stale: true, origin: "ai" }))).toBe("Source changed");
  expect(tileLabel(t, tile({ origin: "ai" }))).toBe("AI draft");
  expect(tileLabel(t, tile({ origin: "import" }))).toBe("Imported");
  expect(tileLabel(t, tile())).toBe("Edited · Linh");
  expect(tileLabel(t, tile({ updatedBy: null }))).toBe("To review");
  expect(statusLine(t, null)).toBe("Not translated yet.");
  expect(statusLine(t, tile({ status: "approved" }))).toBe("Approved by Linh Nguyen.");
  expect(statusLine(t, tile({ stale: true }))).toContain("The source changed");
  expect(statusLine(t, tile())).toBe("Edited by Linh Nguyen. Not approved yet.");
  expect(approvedCount(row("1", { vi: tile({ status: "approved" }), ja: tile() }))).toBe(1);
});

test("languages take a colour by their place in the project, and a name readers know", () => {
  expect(languageTone(languages, "vi")).toBe(1);
  expect(languageTone(languages, "fr")).toBe(5);
  expect(
    languageTone(
      Array.from({ length: 10 }, (_, index) => `l${index}`),
      "l8",
    ),
  ).toBe(1);
  expect(languageName("vi")).toBe("Tiếng Việt");
  expect(languageName("pt-BR")).toBe("Português (BR)");
  expect(languageName("tlh")).toBe("tlh");
});

test("a long board is drawn only where it is visible", () => {
  expect(shouldVirtualize(199, 4)).toBe(false);
  expect(shouldVirtualize(200, 1)).toBe(true);
  expect(shouldVirtualize(100, 8)).toBe(true);
});

test("the AI button offers the missing tiles of the given languages, up to one run and the month's limit", () => {
  const all = [coverage("vi", 3, 2, 6), coverage("ja", 2, 1, 6)];
  expect(fillOffer(t, all, ["vi", "ja"], { tiles: 0, limit: null }, 500)).toEqual({
    count: 4,
    blocked: null,
  });
  expect(fillOffer(t, all, ["ja"], { tiles: 0, limit: null }, 500).count).toBe(3);
  expect(fillOffer(t, all, ["vi", "ja"], { tiles: 0, limit: null }, 2).count).toBe(2);
  expect(fillOffer(t, all, ["vi", "ja"], { tiles: 1997, limit: 2000 }, 500).count).toBe(3);
  expect(fillOffer(t, all, ["vi", "ja"], { tiles: 2000, limit: 2000 }, 500)).toEqual({
    count: 0,
    blocked: "This workspace has used all 2000 AI drafts and readings for this month.",
  });
});

test("a finished AI run says how many drafts were added and how many tiles stayed missing", () => {
  expect(fillSummary(t, { saved: 5, notSaved: 0 })).toBe("5 AI drafts added for review.");
  expect(fillSummary(t, { saved: 1, notSaved: 0 })).toBe("1 AI draft added for review.");
  expect(fillSummary(t, { saved: 4, notSaved: 1 })).toBe(
    "4 AI drafts added for review. 1 tile was not drafted; each one says why.",
  );
  expect(fillSummary(t, { saved: 0, notSaved: 2 })).toBe(
    "2 tiles were not drafted; each one says why.",
  );
  expect(fillSummary(t, { saved: 0, notSaved: 0 })).toBe("Nothing was missing.");
});
