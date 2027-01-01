import { decodeText, type Encoding, encodeText, withoutBom } from "./encoding";
import { BOM, hasLoneSurrogate } from "./text-edits";
import {
  type Entry,
  type FileAdapter,
  type FileContents,
  type FileData,
  FormatError,
  type FormatId,
  type FormatLoss,
  MAX_FILE_BYTES,
  type ReadOptions,
  refuseRepeatedNames,
  type WriteOptions,
  type WrittenFile,
} from "./types";

export class Unholdable extends Error {}

export type OpenOptions = WriteOptions & {
  encoding: Encoding;
  wantedNames: ReadonlySet<string>;
};

export type Alteration = string | undefined;

export type FileEditor<Data extends FileData> = {
  entries: Entry[];
  losses: FormatLoss[];
  has(name: string): boolean;
  set(name: string, text: string): Alteration;
  add(entry: Entry): Alteration;
  remove(name: string): void;
  finish(): Data;
};

export type FormatDefinition<Data extends FileData> = {
  id: FormatId;
  extension: string;
  multilingual?: boolean;
  keepsContext?: boolean;
  escapesSurrogates?: boolean;
  allowsLatin1?: boolean;
  detect(data: Data, filename: string): boolean;
  languages?(data: Data): string[];
  blank(options: WriteOptions): Data;
  open(data: Data, options: OpenOptions): FileEditor<Data>;
  plurals?: {
    canonical(text: string, lang: string): string;
    exact?(text: string, lang: string): string;
    variableOf(text: string): string | null;
  };
};

type Codec<Data extends FileData> = {
  binary: boolean;
  decode(data: FileData): { content: Data; encoding: Encoding; restore(content: Data): FileData };
};

export function reasonOf(error: unknown): string {
  if (error instanceof Unholdable) return error.message;
  throw error;
}

export const leftOut = (name: string, reason: string): FormatLoss => ({
  name,
  effect: "left-out",
  reason,
});

export const plainTag = (tag: string) => tag.trim().replaceAll("_", "-").toLowerCase();
export const sameLanguage = (a: string, b: string) => plainTag(a) === plainTag(b);
export const isSourceLanguage = ({ lang, sourceLang }: ReadOptions) =>
  sourceLang !== undefined && sameLanguage(lang, sourceLang);

export function sourceTextsOf({ source }: WriteOptions): ReadonlyMap<string, string> {
  return new Map((source ?? []).map((entry) => [entry.name, entry.text]));
}

function refuseLargeFile(data: FileData): void {
  if (data.length > MAX_FILE_BYTES) {
    throw new FormatError("The file is larger than 5 MB. Split it into several files.");
  }
}

function checkCharacters<Data extends FileData>(
  format: FormatDefinition<Data>,
  entry: Entry,
): void {
  if (format.escapesSurrogates) return;
  if (hasLoneSurrogate(entry.text) || hasLoneSurrogate(entry.name)) {
    throw new Unholdable("has half of a character pair, which this format cannot hold");
  }
}

const READS_AS_NUMBER =
  "has a placeholder such as %d in a plural, and the file reads it back as the number";

function differencesAfterWriting<Data extends FileData>(
  format: FormatDefinition<Data>,
  before: FileEditor<Data>,
  after: FileEditor<Data>,
  written: ReadonlyMap<string, { text: string; altered: boolean }>,
  removed: ReadonlySet<string>,
  lang: string,
): { failed: Map<string, string>; alterations: FormatLoss[] } {
  const failed = new Map<string, string>();
  const alterations: FormatLoss[] = [];
  const now = new Map(after.entries.map(({ name, text }) => [name, text]));
  for (const [name, { text, altered }] of written) {
    const found = now.get(name);
    if (found === text || altered) continue;
    const { plurals } = format;
    if (
      found !== undefined &&
      plurals !== undefined &&
      plurals.canonical(found, lang) === plurals.canonical(text, lang)
    ) {
      if (plurals.exact?.(found, lang) !== plurals.exact?.(text, lang)) {
        alterations.push({ name, effect: "altered", reason: READS_AS_NUMBER });
      }
      const wanted = plurals.variableOf(text);
      const given = plurals.variableOf(found);
      if (wanted !== null && given !== null && wanted !== given) {
        alterations.push({
          name,
          effect: "altered",
          reason: `counts by {${wanted}}, and the file reads back as {${given}}`,
        });
      }
      continue;
    }
    failed.set(name, "would read back as another text from this format");
  }
  if (failed.size > 0) return { failed, alterations };
  const isDamaged = before.entries.some(
    ({ name, text }) => !written.has(name) && !removed.has(name) && now.get(name) !== text,
  );
  if (isDamaged) {
    for (const name of written.keys()) {
      if (!before.has(name)) failed.set(name, "would change how another key of the file is read");
    }
  }
  return { failed, alterations };
}

function writeInto<Data extends FileData>(
  format: FormatDefinition<Data>,
  content: Data,
  entries: readonly Entry[],
  given: WriteOptions & { encoding: Encoding },
): { content: Data; losses: FormatLoss[] } {
  refuseRepeatedNames(entries);
  const wanted = new Set(entries.map((entry) => entry.name));
  const options: OpenOptions = { ...given, wantedNames: wanted };
  const refused = new Map<string, string>();
  for (;;) {
    const editor = format.open(content, options);
    const current = new Map(editor.entries.map(({ name, text }) => [name, text]));
    const losses: FormatLoss[] = [];
    const written = new Map<string, { text: string; altered: boolean }>();
    const removed = new Set<string>();

    for (const name of options.remove ?? []) {
      if (wanted.has(name) || !editor.has(name) || removed.has(name)) continue;
      try {
        editor.remove(name);
        removed.add(name);
      } catch (error) {
        losses.push({ name, effect: "kept", reason: reasonOf(error) });
      }
    }
    for (const entry of entries) {
      const { name, text } = entry;
      const refusal = refused.get(name);
      if (refusal !== undefined) {
        losses.push(leftOut(name, refusal));
        continue;
      }
      if (current.get(name) === text) continue;
      try {
        checkCharacters(format, entry);
        const reason = editor.has(name) ? editor.set(name, text) : editor.add(entry);
        if (reason !== undefined) losses.push({ name, effect: "altered", reason });
        written.set(name, { text, altered: reason !== undefined });
      } catch (error) {
        losses.push(leftOut(name, reasonOf(error)));
      }
    }
    if (written.size === 0 && removed.size === 0) return { content, losses };

    const result = editor.finish();
    const after = format.open(result, options);
    const { failed, alterations } = differencesAfterWriting(
      format,
      editor,
      after,
      written,
      removed,
      options.lang,
    );
    if (failed.size === 0) return { content: result, losses: [...losses, ...alterations] };
    for (const [name, reason] of failed) refused.set(name, reason);
  }
}

const isBlank = (content: FileData) =>
  content.length === 0 || (typeof content === "string" && withoutBom(content).trim() === "");

const startLike = <Data extends FileData>(blank: Data, start: Data) =>
  typeof blank === "string" && blank.startsWith(BOM) ? ((BOM + start) as Data) : start;

function buildAdapter<Data extends FileData>(
  format: FormatDefinition<Data>,
  codec: Codec<Data>,
): FileAdapter {
  const multilingual = format.multilingual ?? false;
  const languagesIn = (content: Data) => format.languages?.(content) ?? [];

  return {
    id: format.id,
    extension: format.extension,
    binary: codec.binary,
    multilingual,
    nativePlurals: format.plurals !== undefined,
    keepsContext: format.keepsContext ?? false,

    detect(data, filename) {
      try {
        return format.detect(codec.decode(data).content, filename);
      } catch (error) {
        if (error instanceof FormatError) return false;
        throw error;
      }
    },

    languages: (data) => languagesIn(codec.decode(data).content),

    read(data, options): FileContents {
      const { content, encoding } = codec.decode(data);
      const languages = languagesIn(content);
      if (
        multilingual &&
        languages.length > 0 &&
        !languages.some((found) => sameLanguage(found, options.lang))
      ) {
        throw new FormatError(
          `The file has no texts in "${options.lang}". It has: ${languages.join(", ")}.`,
        );
      }
      const { entries, losses } = format.open(content, {
        ...options,
        encoding,
        wantedNames: new Set(),
      });
      refuseRepeatedNames(entries);
      return { entries, languages, losses };
    },

    merge(existing, entries, options): WrittenFile {
      const { content, encoding, restore } = codec.decode(existing);
      const start = isBlank(content) ? startLike(content, format.blank(options)) : content;
      const result = writeInto(format, start, entries, { ...options, encoding });
      const data = result.content === content ? existing : restore(result.content);
      return { data, losses: result.losses };
    },

    create(entries, options): WrittenFile {
      const blank = format.blank(options);
      const result = writeInto(format, blank, entries, { ...options, encoding: "utf-8" });
      return { data: result.content, losses: result.losses };
    },
  };
}

const textCodec = (allowsLatin1: boolean): Codec<string> => ({
  binary: false,
  decode(data) {
    refuseLargeFile(data);
    if (typeof data === "string") {
      return { content: data, encoding: "utf-8", restore: (content) => content };
    }
    const { text, encoding } = decodeText(data, allowsLatin1);
    return {
      content: text,
      encoding,
      restore: (content) => encodeText({ text: content, encoding }),
    };
  },
});

const bytesCodec: Codec<Uint8Array> = {
  binary: true,
  decode(data) {
    if (typeof data === "string") {
      throw new FormatError("This format is a binary file. Give its bytes, not text.");
    }
    refuseLargeFile(data);
    return { content: data, encoding: "utf-8", restore: (content) => content };
  },
};

export const defineTextFormat = (format: FormatDefinition<string>): FileAdapter =>
  buildAdapter(format, textCodec(format.allowsLatin1 ?? false));

export const defineBinaryFormat = (format: FormatDefinition<Uint8Array>): FileAdapter =>
  buildAdapter(format, bytesCodec);

export const hasExtension = (filename: string, ...extensions: string[]) =>
  extensions.some((extension) => filename.toLowerCase().endsWith(`.${extension}`));

export const hasNoTellingExtension = (filename: string) =>
  !/\.\w+$/.test(filename) || hasExtension(filename, "txt");
