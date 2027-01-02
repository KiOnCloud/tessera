import { androidXml } from "./android";
import { composeXml } from "./compose";
import { csv } from "./csv";
import { i18next } from "./i18next";
import { iosStrings } from "./ios-strings";
import { arbFile, jsonFlatFile, jsonNestedFile } from "./json-file-adapters";
import { po } from "./po";
import { properties } from "./properties";
import { resx } from "./resx";
import { iosStringsdict } from "./stringsdict";
import type { FileAdapter, FileData, FormatId } from "./types";
import { xcstrings } from "./xcstrings";
import { xliff } from "./xliff";
import { xliffApple } from "./xliff-apple";
import { xlsx } from "./xlsx";
import { yaml, yamlFlat, yamlRails } from "./yaml";

export const MOST_SPECIFIC_FIRST: readonly FileAdapter[] = [
  xlsx,
  xcstrings,
  arbFile,
  i18next,
  jsonNestedFile,
  jsonFlatFile,
  xliffApple,
  xliff,
  resx,
  iosStringsdict,
  composeXml,
  androidXml,
  iosStrings,
  po,
  properties,
  csv,
  yamlRails,
  yamlFlat,
  yaml,
];

export function fileAdapterFor(id: FormatId): FileAdapter {
  const adapter = MOST_SPECIFIC_FIRST.find((candidate) => candidate.id === id);
  if (adapter === undefined) throw new Error(`no adapter is registered for ${id}`);
  return adapter;
}

export function firstAdapterFor(data: FileData, filename: string): FileAdapter | undefined {
  return MOST_SPECIFIC_FIRST.find((adapter) => adapter.detect(data, filename));
}
