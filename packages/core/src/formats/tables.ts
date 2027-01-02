import {
  type FileEditor,
  isSourceLanguage,
  leftOut,
  type OpenOptions,
  sameLanguage,
  Unholdable,
} from "./file-format";
import type { Entry, FileData, FormatLoss, WriteOptions } from "./types";

export const MAX_CELLS = 500_000;

export type Grid = {
  rows: readonly (readonly string[])[];
  lockedCell(row: number, column: number): string | undefined;
  brokenCell(row: number, column: number): string | undefined;
  refuse(row: number, column: number, message: string): never;
};

export type GridChanges = {
  cells: Map<number, Map<number, string>>;
  removed: Set<number>;
  added: string[][];
  width: number;
};

type Columns = {
  header: number;
  key: number;
  context: number | undefined;
  text: number | undefined;
  languages: { tag: string; column: number }[];
};

type Place = { grid: number; row: number };

const KEY_NAMES = ["key", "keys", "name", "identifier", "string id", "string key"];
const CONTEXT_NAMES = ["context", "description", "comment", "comments", "note", "notes"];
const TEXT_NAMES = ["text", "value", "translation", "string"];
const LANGUAGE_TAG = /^(?:[^()]*\()?([a-z]{2,3}(?:[-_][a-z0-9]{2,8})*)\)?$/i;

const isBlankRow = (row: readonly string[]) => row.every((text) => text.trim() === "");

function languageOfHeader(header: string): string | undefined {
  const tag = LANGUAGE_TAG.exec(header.trim())?.[1];
  if (tag === undefined) return undefined;
  const isShort = /^[a-z]{2}(?:[-_]|$)/i.test(tag);
  try {
    const known = Intl.PluralRules.supportedLocalesOf(tag.replaceAll("_", "-"));
    return isShort || known.length > 0 ? tag : undefined;
  } catch {
    return undefined;
  }
}

function findColumns(rows: Grid["rows"]): Columns | undefined {
  const header = rows.findIndex((row) => !isBlankRow(row));
  const titles = (rows[header] ?? []).map((title) => title.trim().toLowerCase());
  const find = (names: readonly string[]) => {
    const at = titles.findIndex((title) => names.includes(title));
    return at < 0 ? undefined : at;
  };
  const key = find(KEY_NAMES) ?? (titles[0] === "id" ? 0 : undefined);
  if (key === undefined) return undefined;
  const context = find(CONTEXT_NAMES);
  const languages = (rows[header] ?? []).flatMap((title, column) => {
    const tag = column === key || column === context ? undefined : languageOfHeader(title);
    return tag === undefined ? [] : [{ tag, column }];
  });
  const text = languages.length === 0 ? find(TEXT_NAMES) : undefined;
  return { header, key, context, text, languages };
}

export const hasTranslations = (rows: Grid["rows"]): boolean => {
  const columns = findColumns(rows);
  return columns !== undefined && (columns.text !== undefined || columns.languages.length > 0);
};

export function languagesOfTables(grids: readonly Grid[]): string[] {
  const found: string[] = [];
  for (const { rows } of grids) {
    for (const { tag } of findColumns(rows)?.languages ?? []) {
      if (!found.some((known) => sameLanguage(known, tag))) found.push(tag);
    }
  }
  return found;
}

export const newTableHeader = ({ lang }: WriteOptions) => ["key", "context", lang];

class TableSheet {
  readonly changes: GridChanges;
  readonly columns: Columns;
  readonly languageColumn: number | undefined;

  constructor(
    readonly grid: Grid,
    lang: string,
  ) {
    const columns = findColumns(grid.rows);
    if (columns === undefined) {
      grid.refuse(0, 0, 'the first row must name the columns, such as "key", "context" and "en".');
    }
    this.columns = columns;
    this.languageColumn =
      columns.text ?? columns.languages.find(({ tag }) => sameLanguage(tag, lang))?.column;
    const width = grid.rows.reduce((widest, row) => Math.max(widest, row.length), 0);
    this.changes = { cells: new Map(), removed: new Set(), added: [], width };
  }

  get hasOneLanguage(): boolean {
    return this.columns.text !== undefined || this.columns.languages.length < 2;
  }

  cellAt(row: number, column: number | undefined): string {
    return column === undefined ? "" : (this.grid.rows[row]?.[column] ?? "");
  }

  change(row: number, column: number, text: string): void {
    const cells = this.changes.cells.get(row) ?? new Map<number, string>();
    cells.set(column, text);
    this.changes.cells.set(row, cells);
  }

  private newColumn: number | undefined;

  writableColumn(lang: string): number {
    const column = this.languageColumn ?? this.newColumn;
    const width = this.changes.width + (column === undefined ? 1 : 0);
    if (width * (this.grid.rows.length + this.changes.added.length + 1) > MAX_CELLS) {
      throw new Unholdable("has no room in the table, which would have too many cells");
    }
    if (column !== undefined) return column;
    this.newColumn = this.changes.width;
    this.changes.width++;
    this.change(this.columns.header, this.newColumn, lang);
    return this.newColumn;
  }
}

export function openTables<Data extends FileData>(
  grids: readonly Grid[],
  options: OpenOptions,
  checkText: (text: string) => void,
  write: (changes: readonly GridChanges[]) => Data,
): FileEditor<Data> {
  const { lang } = options;
  const sheets = grids.map((grid) => new TableSheet(grid, lang));
  const places = new Map<string, Place>();
  const entries: Entry[] = [];
  const losses: FormatLoss[] = [];

  sheets.forEach((sheet, index) => {
    const { columns, grid, languageColumn } = sheet;
    for (let row = columns.header + 1; row < grid.rows.length; row++) {
      const name = sheet.cellAt(row, columns.key);
      if (isBlankRow(grid.rows[row] ?? []) || name === "") {
        if (sheet.cellAt(row, languageColumn) !== "") {
          losses.push(leftOut("", `has a text in row ${row + 1} of the table, and no key`));
        }
        continue;
      }
      if (places.has(name)) {
        grid.refuse(
          row,
          columns.key,
          `the key "${name}" appears more than once. Keep one of them.`,
        );
      }
      places.set(name, { grid: index, row });
      const problem =
        languageColumn === undefined ? undefined : grid.brokenCell(row, languageColumn);
      if (problem !== undefined) {
        losses.push(leftOut(name, problem));
        continue;
      }
      const text = sheet.cellAt(row, languageColumn);
      const context = sheet.cellAt(row, columns.context).trim();
      if (text !== "") entries.push({ name, text, ...(context === "" ? {} : { context }) });
    }
  });

  const refuseEmpty = (text: string) => {
    if (text === "") throw new Unholdable("is empty, which a table shows as not translated");
  };

  return {
    entries,
    losses,
    has: (name) => places.has(name),

    set(name, text) {
      const place = places.get(name);
      const sheet = sheets[place?.grid ?? -1];
      if (place === undefined || sheet === undefined) return undefined;
      refuseEmpty(text);
      checkText(text);
      const column = sheet.writableColumn(lang);
      const locked = sheet.grid.lockedCell(place.row, column);
      if (locked !== undefined) throw new Unholdable(locked);
      sheet.change(place.row, column, text);
      return undefined;
    },

    add({ name, text, context }) {
      const [sheet] = sheets;
      if (sheet === undefined) return undefined;
      if (name === "") throw new Unholdable("has no name, which a table cannot hold");
      refuseEmpty(text);
      checkText(name);
      checkText(text);
      const note = context?.trim() ?? "";
      checkText(note);
      const column = sheet.writableColumn(lang);
      const row: string[] = Array.from({ length: sheet.changes.width }, () => "");
      row[sheet.columns.key] = name;
      if (sheet.columns.context !== undefined) row[sheet.columns.context] = note;
      row[column] = text;
      sheet.changes.added.push(row);
      return note !== "" && sheet.columns.context === undefined
        ? "loses its context, as the table has no column for it"
        : undefined;
    },

    remove(name) {
      const place = places.get(name);
      const sheet = sheets[place?.grid ?? -1];
      if (place === undefined || sheet === undefined) return;
      const { grid, languageColumn } = sheet;
      if (sheet.hasOneLanguage || isSourceLanguage(options)) {
        const cells = grid.rows[place.row] ?? [];
        const locked = cells.map((_, column) => grid.lockedCell(place.row, column));
        if (locked.some((reason) => reason !== undefined)) {
          throw new Unholdable("has a formula in its row of the table");
        }
        sheet.changes.removed.add(place.row);
        return;
      }
      if (languageColumn === undefined || sheet.cellAt(place.row, languageColumn) === "") return;
      const locked = grid.lockedCell(place.row, languageColumn);
      if (locked !== undefined) throw new Unholdable(locked);
      sheet.change(place.row, languageColumn, "");
    },

    finish: () => write(sheets.map(({ changes }) => changes)),
  };
}
