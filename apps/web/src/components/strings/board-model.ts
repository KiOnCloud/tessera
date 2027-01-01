import { type TileStatus, tileStatus } from "@tessera/core/status";
import type { Coverage, StringRow, StringsPage, Tile } from "~/server/repo/strings";

export const MAX_DEFAULT_LANGUAGES = 4;
export const LANGUAGE_TONES = 8;
export const BOARD_STATUSES = ["missing", "review", "approved"] as const;

export type BoardSearch = {
  ns?: string;
  langs?: string;
  status?: TileStatus;
  q?: string;
  tags?: string;
  key?: string;
  lang?: string;
};

export type TileRef = { keyId: string; lang: string };

export type BoardView = {
  shown: string[];
  status: TileStatus | null;
  search: string;
  tags: string;
  namespace: string | null;
  selected: TileRef | null;
};

export type BoardQuery = {
  status?: TileStatus;
  languages?: string[];
  search?: string;
  tags?: string;
  namespace?: string;
};

export type BoardCounts = { approved: number; review: number; missing: number; total: number };

const textOf = (value: unknown): string | undefined => {
  if (typeof value === "string") return value === "" ? undefined : value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return undefined;
};

const isStatus = (value: unknown): value is TileStatus =>
  BOARD_STATUSES.some((status) => status === value);

export function readBoardSearch(input: Record<string, unknown>): BoardSearch {
  const search: BoardSearch = {};
  const langs = textOf(input.langs);
  const q = textOf(input.q);
  const tags = textOf(input.tags);
  const ns = textOf(input.ns);
  const key = textOf(input.key);
  const lang = textOf(input.lang);
  if (langs !== undefined) search.langs = langs;
  if (isStatus(input.status)) search.status = input.status;
  if (q !== undefined) search.q = q;
  if (tags !== undefined) search.tags = tags;
  if (ns !== undefined) search.ns = ns;
  if (key !== undefined && lang !== undefined) {
    search.key = key;
    search.lang = lang;
  }
  return search;
}

export function defaultLanguages(
  languages: readonly string[],
  assigned: readonly string[],
): string[] {
  const own = languages.filter((lang) => assigned.includes(lang));
  return (own.length > 0 ? own : languages).slice(0, MAX_DEFAULT_LANGUAGES);
}

export function resolveView(
  search: BoardSearch,
  languages: readonly string[],
  defaults: readonly string[],
): BoardView {
  const asked = new Set((search.langs ?? "").split(","));
  const picked = languages.filter((lang) => asked.has(lang));
  const shown = picked.length > 0 ? picked : [...defaults];
  const selected =
    search.key !== undefined && search.lang !== undefined && shown.includes(search.lang)
      ? { keyId: search.key, lang: search.lang }
      : null;
  return {
    shown,
    status: search.status ?? null,
    search: search.q ?? "",
    tags: search.tags ?? "",
    namespace: search.ns ?? null,
    selected,
  };
}

export function toSearch(view: BoardView, defaults: readonly string[]): BoardSearch {
  const search: BoardSearch = {};
  if (view.shown.join(",") !== defaults.join(",")) search.langs = view.shown.join(",");
  if (view.status !== null) search.status = view.status;
  if (view.search.trim() !== "") search.q = view.search.trim();
  if (view.tags.trim() !== "") search.tags = view.tags.trim();
  if (view.namespace !== null) search.ns = view.namespace;
  if (view.selected !== null) {
    search.key = view.selected.keyId;
    search.lang = view.selected.lang;
  }
  return search;
}

export function boardQuery(view: BoardView): BoardQuery {
  const query: BoardQuery = {};
  if (view.status !== null) {
    query.status = view.status;
    query.languages = view.shown;
  }
  if (view.search.trim() !== "") query.search = view.search.trim();
  if (view.tags.trim() !== "") query.tags = view.tags.trim();
  if (view.namespace !== null) query.namespace = view.namespace;
  return query;
}

export function toggleLanguage(
  view: BoardView,
  lang: string,
  languages: readonly string[],
): BoardView {
  const wanted = view.shown.includes(lang)
    ? view.shown.filter((shown) => shown !== lang)
    : [...view.shown, lang];
  if (wanted.length === 0) return view;
  const shown = languages.filter((candidate) => wanted.includes(candidate));
  const selected =
    view.selected !== null && shown.includes(view.selected.lang) ? view.selected : null;
  return { ...view, shown, selected };
}

export function tileOf(row: StringRow, lang: string): Tile | null {
  return row.tiles[lang] ?? null;
}

export function statusOf(row: StringRow, lang: string): TileStatus {
  return tileStatus(tileOf(row, lang));
}

export function matchesStatus(
  row: StringRow,
  status: TileStatus | null,
  shown: readonly string[],
): boolean {
  return status === null || shown.some((lang) => statusOf(row, lang) === status);
}

export function boardCounts(coverage: readonly Coverage[], shown: readonly string[]): BoardCounts {
  const counts = { approved: 0, review: 0, missing: 0, total: 0 };
  for (const entry of coverage) {
    if (!shown.includes(entry.lang)) continue;
    counts.approved += entry.approved;
    counts.review += entry.review;
    counts.missing += entry.missing;
    counts.total += entry.total;
  }
  return counts;
}

export type FillOffer = { count: number; blocked: string | null };

export function fillOffer(
  coverage: readonly Coverage[],
  languages: readonly string[],
  usage: { tiles: number; limit: number | null },
  runLimit: number,
): FillOffer {
  const missing = boardCounts(coverage, languages).missing;
  const left = usage.limit === null ? Number.POSITIVE_INFINITY : usage.limit - usage.tiles;
  if (left <= 0) {
    return {
      count: 0,
      blocked: `This workspace has used all ${usage.limit} AI drafts for this month.`,
    };
  }
  return { count: Math.min(missing, runLimit, left), blocked: null };
}

export function fillSummary(result: { saved: number; notSaved: number }): string {
  const saved = `${result.saved} AI ${result.saved === 1 ? "draft" : "drafts"} added for review.`;
  if (result.notSaved === 0) return result.saved === 0 ? "Nothing was missing." : saved;
  const kept = `${result.notSaved} ${result.notSaved === 1 ? "tile was" : "tiles were"} not drafted; each one says why.`;
  return result.saved === 0 ? kept : `${saved} ${kept}`;
}

export function nextReviewTile(
  rows: readonly StringRow[],
  shown: readonly string[],
  mayTranslate: readonly string[],
  after: TileRef,
): TileRef | null {
  const order = rows.flatMap((row) => shown.map((lang) => ({ row, lang })));
  const at = order.findIndex((entry) => entry.row.id === after.keyId && entry.lang === after.lang);
  for (let step = 1; step < order.length; step += 1) {
    const entry = order[(Math.max(at, 0) + step) % order.length];
    if (entry === undefined) continue;
    if (mayTranslate.includes(entry.lang) && statusOf(entry.row, entry.lang) === "review") {
      return { keyId: entry.row.id, lang: entry.lang };
    }
  }
  return null;
}

export function rowWithTile(row: StringRow, at: TileRef, tile: Tile | null): StringRow {
  if (row.id !== at.keyId) return row;
  const { [at.lang]: _replaced, ...others } = row.tiles;
  return { ...row, tiles: tile === null ? others : { ...others, [at.lang]: tile } };
}

export function pagesWithTile(
  pages: readonly StringsPage[],
  at: TileRef,
  tile: Tile | null,
): StringsPage[] {
  return pages.map((page) =>
    page.rows.some((row) => row.id === at.keyId)
      ? { ...page, rows: page.rows.map((row) => rowWithTile(row, at, tile)) }
      : page,
  );
}

export function coverageWithMove(
  coverage: readonly Coverage[],
  lang: string,
  from: TileStatus,
  to: TileStatus,
): Coverage[] {
  return coverage.map((entry) => {
    if (entry.lang !== lang || from === to) return entry;
    const moved = { ...entry, [from]: entry[from] - 1, [to]: entry[to] + 1 };
    return {
      ...moved,
      percent: moved.total === 0 ? 0 : Math.round((moved.approved / moved.total) * 100),
    };
  });
}

export function approvedCount(row: StringRow): number {
  return Object.values(row.tiles).filter((tile) => tileStatus(tile) === "approved").length;
}

const firstName = (name: string | null) => name?.trim().split(/\s+/)[0] ?? "";

export function tileLabel(tile: Tile | null): string {
  const status = tileStatus(tile);
  if (tile === null || status === "missing") return "Missing";
  if (status === "approved") return "Approved";
  if (tile.stale) return "Source changed";
  if (tile.origin === "ai") return "AI draft";
  if (tile.origin === "import") return "Imported";
  if (tile.origin === "memory") return "From memory";
  const by = firstName(tile.updatedBy);
  return by === "" ? "To review" : `Edited · ${by}`;
}

export function statusLine(tile: Tile | null): string {
  const status = tileStatus(tile);
  if (tile === null || status === "missing") return "Not translated yet.";
  const by = tile.updatedBy === null ? "" : ` by ${tile.updatedBy}`;
  if (status === "approved") return `Approved${by}.`;
  if (tile.stale) {
    return "The source changed after this translation was written. It still follows the old wording.";
  }
  if (tile.origin === "ai") return "AI draft, waiting for a reviewer.";
  if (tile.origin === "import") return "Imported from a file, waiting for a reviewer.";
  if (tile.origin === "memory") {
    return "The same text was approved before. This translation of it waits for a reviewer.";
  }
  return `Edited${by}. Not approved yet.`;
}

export function languageTone(languages: readonly string[], lang: string): number {
  return (Math.max(languages.indexOf(lang), 0) % LANGUAGE_TONES) + 1;
}

export function tileElementId(at: TileRef): string {
  return `tile-${at.keyId}-${at.lang}`;
}

export function shouldVirtualize(keys: number, languages: number): boolean {
  return keys >= 200 || keys * languages >= 800;
}
