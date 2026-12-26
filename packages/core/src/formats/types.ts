import type { JsonMember, TextStyle } from "./json-text";

export const FILE_FORMAT_IDS = ["json-flat", "json-nested", "arb"] as const;
export type FileFormatId = (typeof FILE_FORMAT_IDS)[number];

export const MAX_FILE_BYTES = 5 * 1024 * 1024;

export const FILE_FORMAT_NAMES: Record<FileFormatId, string> = {
  "json-flat": "Flat JSON",
  "json-nested": "Nested JSON",
  arb: "Flutter ARB",
};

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
