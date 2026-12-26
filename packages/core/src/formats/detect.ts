import { arb } from "./arb";
import { jsonFlat } from "./json-flat";
import { jsonNested } from "./json-nested";
import type { FileFormatId, FormatAdapter, ParsedFile } from "./types";

export const ADAPTERS: readonly FormatAdapter[] = [arb, jsonNested, jsonFlat];

export function adapterFor(id: FileFormatId): FormatAdapter {
  const adapter = ADAPTERS.find((candidate) => candidate.id === id);
  if (adapter === undefined) throw new Error(`no adapter is registered for ${id}`);
  return adapter;
}

export function detectFormat(text: string, filename: string): FileFormatId | null {
  return ADAPTERS.find((adapter) => adapter.detect(text, filename))?.id ?? null;
}

export function keepsItsBytes(adapter: FormatAdapter, text: string, parsed: ParsedFile): boolean {
  return adapter.serialize(parsed.entries, parsed.layout) === text;
}

export function fileNameFor(format: FileFormatId, lang: string): string {
  return format === "arb" ? `app_${lang.replaceAll("-", "_")}.arb` : `${lang}.json`;
}
