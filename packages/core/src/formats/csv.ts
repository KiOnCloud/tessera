import { defineTextFormat, hasExtension, type OpenOptions } from "./file-format";
import {
  type Grid,
  type GridChanges,
  hasTranslations,
  languagesOfTables,
  MAX_CELLS,
  newTableHeader,
  openTables,
} from "./tables";
import { applyEdits, type Edit, failAt, newlineOf } from "./text-edits";
import { FormatError } from "./types";

type Cell = { text: string; start: number; end: number; isQuoted: boolean };
type Table = { cells: Cell[][]; delimiter: string };

const DELIMITERS = [",", ";", "\t"];
const RUNS_AS_FORMULA = /^'*[=+\-@\t\r]/;
const GUARDED = /^'+[=+\-@\t\r]/;
const NEEDS_QUOTES = /["\r\n,;\t]|^\s|\s$/;

const guard = (text: string) => (RUNS_AS_FORMULA.test(text) ? `'${text}` : text);
const unguard = (text: string) => (GUARDED.test(text) ? text.slice(1) : text);

function encodeCell(text: string, isQuoted: boolean): string {
  const guarded = guard(text);
  return isQuoted || NEEDS_QUOTES.test(guarded) ? `"${guarded.replaceAll('"', '""')}"` : guarded;
}

function delimiterOf(source: string): string {
  let isQuoted = false;
  for (const character of source) {
    if (character === '"') isQuoted = !isQuoted;
    else if (!isQuoted && DELIMITERS.includes(character)) return character;
  }
  return ",";
}

function readQuotedCell(source: string, start: number): Cell {
  let text = "";
  let at = start + 1;
  for (;;) {
    const quote = source.indexOf('"', at);
    if (quote < 0) failAt(source, start, 'this cell is never closed with a ".');
    text += source.slice(at, quote);
    at = quote + 1;
    if (source.charAt(at) !== '"') return { text: unguard(text), start, end: at, isQuoted: true };
    text += '"';
    at++;
  }
}

function readTable(source: string): Table {
  const delimiter = delimiterOf(source);
  const endsCell = (character: string) =>
    character === "" || character === delimiter || character === "\n" || character === "\r";
  const cells: Cell[][] = [];
  let count = 0;
  let at = source.startsWith("\uFEFF") ? 1 : 0;
  while (at < source.length) {
    const row: Cell[] = [];
    for (;;) {
      if (++count > MAX_CELLS) {
        throw new FormatError("The table has too many cells. Split it into several files.");
      }
      let cell: Cell;
      if (source.charAt(at) === '"') {
        cell = readQuotedCell(source, at);
        if (!endsCell(source.charAt(cell.end))) {
          failAt(source, cell.end, 'a cell must end after its closing ". Write " as "".');
        }
      } else {
        let end = at;
        while (!endsCell(source.charAt(end))) end++;
        cell = { text: unguard(source.slice(at, end)), start: at, end, isQuoted: false };
      }
      row.push(cell);
      at = cell.end;
      if (source.charAt(at) !== delimiter) break;
      at++;
    }
    cells.push(row);
    at += source.startsWith("\r\n", at) ? 2 : 1;
  }
  return { cells, delimiter };
}

function gridOf(source: string, { cells }: Table): Grid {
  return {
    rows: cells.map((row) => row.map(({ text }) => text)),
    lockedCell: () => undefined,
    brokenCell: () => undefined,
    refuse: (row, column, message) => failAt(source, cells[row]?.[column]?.start ?? 0, message),
  };
}

function writeTable(source: string, table: Table, changes: GridChanges): string {
  const { cells, delimiter } = table;
  const newline = newlineOf(source);
  const edits: Edit[] = [];
  const isWider = changes.width > cells.reduce((widest, row) => Math.max(widest, row.length), 0);

  cells.forEach((row, index) => {
    const start = row[0]?.start ?? 0;
    const end = row.at(-1)?.end ?? start;
    if (changes.removed.has(index)) {
      edits.push({ start, end: cells[index + 1]?.[0]?.start ?? source.length, text: "" });
      return;
    }
    const changed = changes.cells.get(index);
    const isBlank = row.every(({ text }) => text === "");
    const width = isWider && !isBlank ? changes.width : Math.max(0, ...(changed?.keys() ?? [])) + 1;
    for (const [column, text] of changed ?? []) {
      const cell = row[column];
      if (cell === undefined) continue;
      edits.push({ start: cell.start, end: cell.end, text: encodeCell(text, cell.isQuoted) });
    }
    let added = "";
    for (let column = row.length; column < width; column++) {
      added += delimiter + encodeCell(changed?.get(column) ?? "", false);
    }
    if (added !== "") edits.push({ start: end, end, text: added });
  });

  const lines = changes.added.map((row) => {
    const padded = Array.from({ length: changes.width }, (_, column) => row[column] ?? "");
    return padded.map((text) => encodeCell(text, false)).join(delimiter) + newline;
  });
  if (lines.length > 0) {
    const isOpenEnded = !/[\r\n]$/.test(source) && !changes.removed.has(cells.length - 1);
    const text = (isOpenEnded ? newline : "") + lines.join("");
    edits.push({ start: source.length, end: source.length, text });
  }
  return applyEdits(source, edits);
}

function openCsv(source: string, options: OpenOptions) {
  const table = readTable(source);
  return openTables(
    [gridOf(source, table)],
    options,
    () => undefined,
    ([changes]) => (changes === undefined ? source : writeTable(source, table, changes)),
  );
}

export const csv = defineTextFormat({
  id: "csv",
  extension: "csv",
  multilingual: true,
  keepsContext: true,
  escapesSurrogates: false,
  detect: (source, filename) =>
    hasExtension(filename, "csv", "tsv") || hasTranslations(gridOf(source, readTable(source)).rows),
  languages: (source) =>
    source.trim() === "" ? [] : languagesOfTables([gridOf(source, readTable(source))]),
  blank: (options) => `${newTableHeader(options).map((title) => encodeCell(title, false))}\n`,
  open: openCsv,
});
