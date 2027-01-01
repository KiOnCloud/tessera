import { LOCALE } from "@tessera/core/formats/arb";
import { adapterFor } from "@tessera/core/formats/detect";
import { fileNameFor, holdsEveryLanguage } from "@tessera/core/formats/file-names";
import { type JsonMember, textNode } from "@tessera/core/formats/json-text";
import {
  DEFAULT_LAYOUT,
  type Entry,
  type FileData,
  type FileFormatId,
  FormatError,
  type FormatId,
  isFileFormatId,
  type Layout,
} from "@tessera/core/formats/types";
import {
  type FileLoss,
  type LanguageEntries,
  writeLanguages,
} from "@tessera/core/formats/write-languages";
import { and, eq, isNull, sql } from "drizzle-orm";
import { untranslated } from "~/i18n/text";
import { stringKey, translation } from "../db/schema";
import type { Db } from "../platform";
import { Refusal } from "../refusal";
import { storedLayouts } from "./file-layouts";
import { listNamespaces } from "./namespaces";
import type { Project } from "./projects";

export type ExportOptions = {
  languages: readonly string[];
  onlyApproved: boolean;
  missing: "empty" | "omit";
  namespace?: string;
  format?: FormatId;
};

export type ExportedFile = { name: string; format: FormatId; data: FileData; losses: FileLoss[] };

type ExportedKey = Entry & { id: string; meta?: JsonMember[] };

const arbLocale = (lang: string) => textNode(lang.replaceAll("-", "_"));

function layoutOf(target: Project, format: FileFormatId, stored: string | undefined): Layout {
  if (stored !== undefined) return JSON.parse(stored) as Layout;
  return format === "arb"
    ? { ...DEFAULT_LAYOUT, head: [[LOCALE, arbLocale(target.sourceLang)]] }
    : DEFAULT_LAYOUT;
}

const layoutFor = (lang: string, layout: Layout): Layout => ({
  ...layout,
  head: layout.head
    .filter(([name]) => name === LOCALE)
    .map(([name]): JsonMember => [name, arbLocale(lang)]),
  tail: [],
});

const liveKeys = (target: Project, namespace: string) =>
  and(
    eq(stringKey.projectId, target.id),
    eq(stringKey.namespace, namespace),
    isNull(stringKey.deletedAt),
  );

async function readKeys(db: Db, target: Project, namespace: string): Promise<ExportedKey[]> {
  const rows = await db
    .select({
      id: stringKey.id,
      name: stringKey.name,
      sourceText: stringKey.sourceText,
      context: stringKey.context,
      meta: stringKey.meta,
    })
    .from(stringKey)
    .where(liveKeys(target, namespace))
    .orderBy(sql`${stringKey.position} is null`, stringKey.position, stringKey.name);
  return rows.map(({ id, name, sourceText, context, meta }) => ({
    id,
    name,
    text: sourceText,
    ...(context === null ? {} : { context }),
    ...(meta === null ? {} : { meta: JSON.parse(meta) as JsonMember[] }),
  }));
}

async function readTranslations(
  db: Db,
  target: Project,
  namespace: string,
  lang: string,
  onlyApproved: boolean,
): Promise<Map<string, string>> {
  const cells = await db
    .select({ keyId: translation.keyId, text: translation.text, status: translation.status })
    .from(translation)
    .innerJoin(stringKey, eq(stringKey.id, translation.keyId))
    .where(and(liveKeys(target, namespace), eq(translation.lang, lang)));
  return new Map(
    cells
      .filter((cell) => !onlyApproved || cell.status === "approved")
      .map((cell) => [cell.keyId, cell.text]),
  );
}

async function entriesOf(
  db: Db,
  target: Project,
  keys: readonly ExportedKey[],
  query: { namespace: string; lang: string; onlyApproved: boolean; missing: "empty" | "omit" },
): Promise<Entry[]> {
  if (query.lang === target.sourceLang) return keys.map(({ id: _id, ...entry }) => entry);
  const texts = await readTranslations(db, target, query.namespace, query.lang, query.onlyApproved);
  return keys.flatMap(({ id, name }) => {
    const text = texts.get(id) ?? (query.missing === "empty" ? "" : undefined);
    return text === undefined ? [] : [{ name, text }];
  });
}

export function requireProjectLanguages(target: Project, languages: readonly string[]): void {
  const unknown = languages.find(
    (lang) => lang !== target.sourceLang && !target.languages.includes(lang),
  );
  if (unknown !== undefined) {
    throw new Refusal(400, "refusal.notLanguageOf", { lang: unknown, project: target.name });
  }
}

async function wantedNamespaces(
  db: Db,
  target: Project,
  wanted: string | undefined,
): Promise<string[]> {
  const present = (await listNamespaces(db, target)).map(({ namespace }) => namespace);
  if (wanted === undefined) return present;
  if (!present.includes(wanted)) {
    throw new Refusal(404, "refusal.noNamespace", {
      project: target.name,
      namespace: wanted,
      present: present.join(", "),
    });
  }
  return [wanted];
}

export async function readEntries(
  db: Db,
  target: Project,
  query: { lang: string; namespace: string; onlyApproved: boolean },
): Promise<Entry[]> {
  requireProjectLanguages(target, [query.lang]);
  await wantedNamespaces(db, target, query.namespace);
  const keys = await readKeys(db, target, query.namespace);
  const entries = await entriesOf(db, target, keys, { ...query, missing: "omit" });
  return entries.map(({ name, text, context }) => ({
    name,
    text,
    ...(context === undefined ? {} : { context }),
  }));
}

function written<Result>(write: () => Result): Result {
  try {
    return write();
  } catch (error) {
    if (error instanceof FormatError) throw new Refusal(409, untranslated(error.message));
    throw error;
  }
}

async function exportNamespace(
  db: Db,
  target: Project,
  options: ExportOptions & { namespace: string; format: FormatId },
  storedLayout: string | undefined,
): Promise<ExportedFile[]> {
  const { format, namespace, onlyApproved } = options;
  const { sourceLang } = target;
  const keys = await readKeys(db, target, namespace);
  const missing = isFileFormatId(format) ? options.missing : "omit";
  const languages: LanguageEntries[] = [];
  for (const lang of options.languages) {
    const query = { namespace, lang, onlyApproved, missing };
    languages.push({ lang, entries: await entriesOf(db, target, keys, query) });
  }

  if (isFileFormatId(format)) {
    const adapter = adapterFor(format);
    const layout = layoutOf(target, format, storedLayout);
    return languages.map(({ lang, entries }) => ({
      name: fileNameFor(format, lang, sourceLang),
      format,
      data: written(() =>
        adapter.serialize(entries, lang === sourceLang ? layout : layoutFor(lang, layout)),
      ),
      losses: [],
    }));
  }

  const source = keys.map(({ id: _id, meta: _meta, ...entry }) => entry);
  const files = holdsEveryLanguage(format) ? [languages] : languages.map((one) => [one]);
  return files.map((held) => ({
    name: fileNameFor(format, held[0]?.lang ?? sourceLang, sourceLang),
    format,
    ...written(() => writeLanguages(format, null, { sourceLang, source, languages: held })),
  }));
}

export async function exportProject(
  db: Db,
  target: Project,
  options: ExportOptions,
): Promise<ExportedFile[]> {
  requireProjectLanguages(target, options.languages);
  const wanted = await wantedNamespaces(db, target, options.namespace);
  const format = options.format ?? target.fileFormat;
  const layouts = await storedLayouts(db, target, format);
  const files: ExportedFile[] = [];
  for (const namespace of wanted) {
    const query = { ...options, namespace, format };
    for (const file of await exportNamespace(db, target, query, layouts.get(namespace))) {
      files.push(wanted.length === 1 ? file : { ...file, name: `${namespace}/${file.name}` });
    }
  }
  return files;
}
