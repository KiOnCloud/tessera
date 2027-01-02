import { fileAdapterFor } from "./file-adapters";
import { isSourceLanguage, sameLanguage } from "./file-format";
import { holdsEveryLanguage } from "./file-names";
import type { Entry, FileAdapter, FileData, FormatId, FormatLoss, ReadOptions } from "./types";

export type LanguageEntries = { lang: string; entries: readonly Entry[] };
export type FileLoss = FormatLoss & { lang: string };
export type FileOfLanguages = { data: FileData; losses: FileLoss[] };

export type FileContent = {
  sourceLang: string;
  source: readonly Entry[];
  languages: readonly LanguageEntries[];
};

function namesIn(adapter: FileAdapter, data: FileData, options: ReadOptions): string[] {
  const isThere =
    !adapter.multilingual ||
    adapter.languages(data).some((lang) => sameLanguage(lang, options.lang));
  return isThere ? adapter.read(data, options).entries.map((entry) => entry.name) : [];
}

export function writeLanguages(
  format: FormatId,
  current: FileData | null,
  { sourceLang, source, languages }: FileContent,
): FileOfLanguages {
  const adapter = fileAdapterFor(format);
  let data = current;
  const losses: FileLoss[] = [];

  const write = (lang: string, entries: readonly Entry[], remove: readonly string[]) => {
    const options = { lang, sourceLang, source, remove };
    const written =
      data === null ? adapter.create(entries, options) : adapter.merge(data, entries, options);
    data = written.data;
    losses.push(...written.losses.map((loss) => ({ ...loss, lang })));
  };

  const hasSource = languages.some(({ lang }) => isSourceLanguage({ lang, sourceLang }));
  if (holdsEveryLanguage(format) && !hasSource) {
    const present = new Set(
      data === null ? [] : namesIn(adapter, data, { lang: sourceLang, sourceLang }),
    );
    const missing = source.filter((entry) => !present.has(entry.name));
    if (missing.length > 0) write(sourceLang, missing, []);
  }
  for (const { lang, entries } of languages) {
    const wanted = new Set(entries.map((entry) => entry.name));
    const gone =
      data === null
        ? []
        : namesIn(adapter, data, { lang, sourceLang }).filter((name) => !wanted.has(name));
    write(lang, entries, gone);
  }
  if (data === null) throw new Error("a file was written for no language");
  return { data, losses };
}
