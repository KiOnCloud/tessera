import type { FileNotes, Sample } from "@tessera/core/api";
import { localeOf } from "@tessera/core/formats/arb";
import { adapterFor, keepsItsBytes } from "@tessera/core/formats/detect";
import { decodeText } from "@tessera/core/formats/encoding";
import { fileAdapterFor } from "@tessera/core/formats/file-adapters";
import { sameLanguage } from "@tessera/core/formats/file-format";
import {
  type Entry,
  type FileData,
  type FileFormatId,
  FormatError,
  type FormatId,
  type FormatLoss,
  isFileFormatId,
  type Layout,
} from "@tessera/core/formats/types";
import { DEFAULT_NAMESPACE } from "@tessera/core/namespaces";
import { Refusal } from "../refusal";
import type { Project } from "./projects";

const SAMPLE_SIZE = 100;

export type UploadedFile = {
  filename: string;
  data: FileData;
  format: FormatId;
  namespace?: string;
};

export type ReadFile = {
  entries: Entry[];
  layout: Layout | null;
  reformatted: boolean;
  locale: string | null;
  losses: FormatLoss[];
};

export const sample = <Item>(items: readonly Item[]): Sample<Item> => ({
  total: items.length,
  items: items.slice(0, SAMPLE_SIZE),
});

export const namespaceOf = (file: UploadedFile) => file.namespace ?? DEFAULT_NAMESPACE;

function unreadableAs<Result>(file: UploadedFile, read: () => Result): Result {
  try {
    return read();
  } catch (error) {
    if (error instanceof FormatError) {
      throw new Refusal(400, "refusal.fileUnreadable", {
        filename: file.filename,
        problem: error.message,
      });
    }
    throw error;
  }
}

function readWithLayout(data: FileData, format: FileFormatId): ReadFile {
  const adapter = adapterFor(format);
  const text = typeof data === "string" ? data : decodeText(data, false).text;
  const parsed = adapter.parse(text);
  return {
    ...parsed,
    reformatted: typeof data !== "string" || !keepsItsBytes(adapter, text, parsed),
    locale: localeOf(parsed.layout.head) ?? null,
    losses: [],
  };
}

export function readUpload(target: Project, file: UploadedFile, lang: string): ReadFile {
  return unreadableAs(file, () => {
    if (isFileFormatId(file.format)) return readWithLayout(file.data, file.format);
    const { entries, languages, losses } = fileAdapterFor(file.format).read(file.data, {
      lang,
      sourceLang: target.sourceLang,
    });
    const [first = null] = languages;
    return {
      entries,
      layout: null,
      reformatted: false,
      locale: languages.find((found) => sameLanguage(found, lang)) ?? first,
      losses,
    };
  });
}

export function languagesInUpload(
  target: Project,
  file: UploadedFile,
): { known: string[]; other: string[] } {
  const found = unreadableAs(file, () => {
    const adapter = fileAdapterFor(file.format);
    return adapter.multilingual ? adapter.languages(file.data) : null;
  });
  if (found === null) {
    throw new Refusal(400, "refusal.oneLanguageFormat", {
      filename: file.filename,
      format: { key: `fileFormat.${file.format}` },
    });
  }
  const isIn = (lang: string) => (other: string) => sameLanguage(lang, other);
  return {
    known: target.languages.filter((lang) => found.some(isIn(lang))),
    other: found.filter((lang) => ![target.sourceLang, ...target.languages].some(isIn(lang))),
  };
}

export const notesOf = (target: Project, file: UploadedFile, read: ReadFile): FileNotes => ({
  filename: file.filename,
  namespace: namespaceOf(file),
  format: file.format,
  exportsAs: target.fileFormat,
  reformatted: read.reformatted,
  locale: read.locale,
  losses: sample(read.losses),
});
