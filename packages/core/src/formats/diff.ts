import { blockingErrors, type PlaceholderSyntax, runChecks } from "../qa/index";
import {
  approve,
  type Cell,
  type HistoryEntry,
  saveDraft,
  type Translation,
  type TranslationStatus,
} from "../status";
import type { Entry } from "./types";

export type KnownKey = {
  name: string;
  sourceText: string;
  context: string | null;
  live: boolean;
};

export type TextChange = { name: string; before: string; after: string };

export type SourceDiff = {
  added: string[];
  changed: TextChange[];
  removed: string[];
  contextChanged: string[];
  unchanged: number;
};

export function diffSource(entries: readonly Entry[], known: readonly KnownKey[]): SourceDiff {
  const byName = new Map(known.map((key) => [key.name, key]));
  const inFile = new Set(entries.map((entry) => entry.name));
  const diff: SourceDiff = {
    added: [],
    changed: [],
    removed: known.filter((key) => key.live && !inFile.has(key.name)).map((key) => key.name),
    contextChanged: [],
    unchanged: 0,
  };
  for (const entry of entries) {
    const existing = byName.get(entry.name);
    if (existing === undefined || !existing.live) {
      diff.added.push(entry.name);
    } else if (existing.sourceText !== entry.text) {
      diff.changed.push({ name: entry.name, before: existing.sourceText, after: entry.text });
    } else if (entry.context !== undefined && entry.context !== (existing.context ?? "")) {
      diff.contextChanged.push(entry.name);
    } else {
      diff.unchanged++;
    }
  }
  return diff;
}

export type KnownTile = { sourceText: string; cell: Cell };

export type TranslationWrite = { name: string; cell: Translation; history: HistoryEntry[] };

export type TranslationDiff = {
  added: string[];
  changed: TextChange[];
  statusOnly: string[];
  heldForReview: string[];
  unknown: string[];
  blank: string[];
  unchanged: number;
  writes: TranslationWrite[];
};

export type TranslationImport = {
  lang: string;
  status: TranslationStatus;
  syntax: PlaceholderSyntax;
};

export function diffTranslations(
  entries: readonly Entry[],
  known: ReadonlyMap<string, KnownTile>,
  options: TranslationImport,
): TranslationDiff {
  const diff: TranslationDiff = {
    added: [],
    changed: [],
    statusOnly: [],
    heldForReview: [],
    unknown: [],
    blank: [],
    unchanged: 0,
    writes: [],
  };
  for (const { name, text } of entries) {
    const tile = known.get(name);
    if (tile === undefined) {
      diff.unknown.push(name);
      continue;
    }
    if (text.trim() === "") {
      diff.blank.push(name);
      continue;
    }
    let passes = options.status === "approved";
    if (passes) {
      const errors = blockingErrors(
        runChecks({
          source: tile.sourceText,
          target: text,
          lang: options.lang,
          glossary: [],
          syntax: options.syntax,
        }),
      );
      if (errors.length > 0) {
        passes = false;
        diff.heldForReview.push(name);
      }
    }
    const result = passes
      ? approve(tile.cell, { text, origin: "import", allowed: true, blockingErrors: [] })
      : saveDraft(tile.cell, text, "import");
    if (!result.ok || result.cell === null || result.history.length === 0) {
      diff.unchanged++;
      continue;
    }
    if (tile.cell === null) {
      diff.added.push(name);
    } else if (tile.cell.text !== text) {
      diff.changed.push({ name, before: tile.cell.text, after: text });
    } else {
      diff.statusOnly.push(name);
    }
    diff.writes.push({ name, cell: result.cell, history: result.history });
  }
  return diff;
}
