export const FILE_FORMAT_IDS = ["json-flat", "json-nested", "arb"] as const;
export type FileFormatId = (typeof FILE_FORMAT_IDS)[number];

export const FILE_FORMAT_NAMES: Record<FileFormatId, string> = {
  "json-flat": "Flat JSON",
  "json-nested": "Nested JSON",
  arb: "Flutter ARB",
};

export function isFileFormatId(value: unknown): value is FileFormatId {
  return FILE_FORMAT_IDS.some((id) => id === value);
}
