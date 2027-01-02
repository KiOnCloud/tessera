import type { JsonMember, TextStyle } from "./json-text";

export const FILE_FORMAT_IDS = ["json-flat", "json-nested", "arb"] as const;
export type FileFormatId = (typeof FILE_FORMAT_IDS)[number];

export const MAX_FILE_BYTES = 5 * 1024 * 1024;

export const FILE_FORMAT_NAMES: Record<FileFormatId, string> = {
  "json-flat": "Flat JSON",
  "json-nested": "Nested JSON",
  arb: "Flutter ARB",
};

export const FORMAT_IDS = [
  ...FILE_FORMAT_IDS,
  "i18next",
  "yaml",
  "yaml-flat",
  "yaml-rails",
  "properties",
  "resx",
  "csv",
  "xlsx",
  "po",
  "xliff",
  "xliff-apple",
  "android-xml",
  "compose-xml",
  "ios-strings",
  "ios-stringsdict",
  "xcstrings",
] as const;
export type FormatId = (typeof FORMAT_IDS)[number];

export const FORMAT_NAMES: Record<FormatId, string> = {
  ...FILE_FORMAT_NAMES,
  i18next: "i18next JSON",
  yaml: "YAML",
  "yaml-flat": "Flat YAML",
  "yaml-rails": "Rails YAML",
  properties: "Java .properties",
  resx: ".NET .resx",
  csv: "CSV",
  xlsx: "Excel workbook",
  po: "gettext PO",
  xliff: "XLIFF 1.2",
  "xliff-apple": "Xcode XLIFF export",
  "android-xml": "Android strings.xml",
  "compose-xml": "Compose Multiplatform strings.xml",
  "ios-strings": "iOS .strings",
  "ios-stringsdict": "iOS .stringsdict",
  xcstrings: "Xcode String Catalog",
};

export function isFormatId(value: unknown): value is FormatId {
  return FORMAT_IDS.some((id) => id === value);
}

export function isFileFormatId(value: unknown): value is FileFormatId {
  return FILE_FORMAT_IDS.some((id) => id === value);
}

export type Entry = {
  name: string;
  text: string;
  context?: string;
  meta?: JsonMember[];
};

export type Layout = TextStyle & {
  head: JsonMember[];
  tail: JsonMember[];
};

export type ParsedFile = { entries: Entry[]; layout: Layout };

export type FormatAdapter = {
  id: FileFormatId;
  detect(text: string, filename: string): boolean;
  parse(text: string): ParsedFile;
  serialize(entries: readonly Entry[], layout: Layout): string;
};

export class FormatError extends Error {}

export type FileData = string | Uint8Array;

export type FormatLoss = {
  name: string;
  effect: "left-out" | "altered" | "kept";
  reason: string;
};

export type ReadOptions = { lang: string; sourceLang?: string };

export type WriteOptions = ReadOptions & {
  source?: readonly Entry[];
  remove?: readonly string[];
};

export type FileContents = { entries: Entry[]; languages: string[]; losses: FormatLoss[] };

export type WrittenFile = { data: FileData; losses: FormatLoss[] };

export type FileAdapter = {
  id: FormatId;
  extension: string;
  binary: boolean;
  multilingual: boolean;
  nativePlurals: boolean;
  keepsContext: boolean;
  detect(data: FileData, filename: string): boolean;
  languages(data: FileData): string[];
  read(data: FileData, options: ReadOptions): FileContents;
  merge(existing: FileData, entries: readonly Entry[], options: WriteOptions): WrittenFile;
  create(entries: readonly Entry[], options: WriteOptions): WrittenFile;
};

export const DEFAULT_LAYOUT: Layout = {
  indent: "  ",
  newline: "\n",
  finalNewline: true,
  bom: false,
  head: [],
  tail: [],
};

export function refuseRepeatedNames(entries: readonly Entry[]): void {
  const seen = new Set<string>();
  for (const { name } of entries) {
    if (seen.has(name)) {
      throw new FormatError(
        `The key "${name}" appears more than once. Keep one of them and import again.`,
      );
    }
    seen.add(name);
  }
}
