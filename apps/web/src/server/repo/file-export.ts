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
import { DEFAULT_NAMESPACE } from "@tessera/core/namespaces";
import type { TagFilter } from "@tessera/core/tags";
import { and, eq, isNull, not, type SQL, sql } from "drizzle-orm";
import { untranslated } from "~/i18n/text";
import { stringKey, translation, translationEvent } from "../db/schema";
import type { Db } from "../platform";
import { Refusal } from "../refusal";
import { storedLayouts } from "./file-layouts";
import { listNamespaces } from "./namespaces";
import type { Project } from "./projects";
import { tagConditions } from "./string-filter";

export type ExportOptions = {
  languages: readonly string[];
  onlyApproved: boolean;
  missing: "empty" | "omit";
  namespace?: string;
  format?: FormatId;
  tags?: TagFilter | null;
  keepsLastApproved?: true;
};

export type ExportedFile = {
  name: string;
  format: FormatId;
  data: FileData;
  losses: FileLoss[];
  languages: string[];
  texts: number;
};

type KeysWanted = Pick<ExportOptions, "tags"> & { namespace: string };
type TextsWanted = KeysWanted &
  Pick<ExportOptions, "onlyApproved" | "missing" | "keepsLastApproved"> & { lang: string };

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

const liveKeys = (target: Project, { namespace, tags }: KeysWanted) =>
  and(
    eq(stringKey.projectId, target.id),
    eq(stringKey.namespace, namespace),
    isNull(stringKey.deletedAt),
    ...(tags ? tagConditions(tags) : []),
  );

async function readKeys(db: Db, target: Project, wanted: KeysWanted): Promise<ExportedKey[]> {
  const rows = await db
    .select({
      id: stringKey.id,
      name: stringKey.name,
      sourceText: stringKey.sourceText,
      context: stringKey.context,
      meta: stringKey.meta,
    })
    .from(stringKey)
    .where(liveKeys(target, wanted))
    .orderBy(sql`${stringKey.position} is null`, stringKey.position, stringKey.name);
  return rows.map(({ id, name, sourceText, context, meta }) => ({
    id,
    name,
    text: sourceText,
    ...(context === null ? {} : { context }),
    ...(meta === null ? {} : { meta: JSON.parse(meta) as JsonMember[] }),
  }));
}

const LATER = sql`later`;
const laterThan = (also: SQL) =>
  sql`exists (select 1 from ${translationEvent} ${LATER}
    where ${LATER}.key_id = ${translationEvent.keyId} and ${LATER}.lang = ${translationEvent.lang}
      and (${LATER}.created_at, ${LATER}.rowid) > (${translationEvent.createdAt}, ${translationEvent}.rowid)
      and ${also})`;

async function readLastApproved(
  db: Db,
  target: Project,
  wanted: TextsWanted,
): Promise<Map<string, string>> {
  const rows = await db
    .select({ keyId: translationEvent.keyId, text: translationEvent.text })
    .from(translationEvent)
    .innerJoin(stringKey, eq(stringKey.id, translationEvent.keyId))
    .innerJoin(
      translation,
      and(
        eq(translation.keyId, translationEvent.keyId),
        eq(translation.lang, translationEvent.lang),
      ),
    )
    .where(
      and(
        liveKeys(target, wanted),
        eq(translationEvent.lang, wanted.lang),
        eq(translationEvent.status, "approved"),
        eq(translation.status, "review"),
        not(laterThan(sql`${LATER}.status = 'approved'`)),
        not(
          laterThan(
            sql`${LATER}.status = 'review' and ${LATER}.stale = 0
              and ${LATER}.text in (${translationEvent.text}, '')`,
          ),
        ),
      ),
    );
  return new Map(rows.map(({ keyId, text }) => [keyId, text]));
}

async function readTranslations(
  db: Db,
  target: Project,
  wanted: TextsWanted,
): Promise<Map<string, string>> {
  const cells = await db
    .select({ keyId: translation.keyId, text: translation.text, status: translation.status })
    .from(translation)
    .innerJoin(stringKey, eq(stringKey.id, translation.keyId))
    .where(and(liveKeys(target, wanted), eq(translation.lang, wanted.lang)));
  const current = cells
    .filter((cell) => !wanted.onlyApproved || cell.status === "approved")
    .map((cell): [string, string] => [cell.keyId, cell.text]);
  const earlier =
    wanted.onlyApproved && wanted.keepsLastApproved
      ? await readLastApproved(db, target, wanted)
      : [];
  return new Map([...earlier, ...current]);
}

async function entriesOf(
  db: Db,
  target: Project,
  keys: readonly ExportedKey[],
  query: TextsWanted,
): Promise<Entry[]> {
  if (query.lang === target.sourceLang) return keys.map(({ id: _id, ...entry }) => entry);
  const texts = await readTranslations(db, target, query);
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
  const keys = await readKeys(db, target, query);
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

const contentOf = (held: readonly LanguageEntries[]) => ({
  languages: held.map(({ lang }) => lang),
  texts: held.reduce((total, { entries }) => total + entries.length, 0),
});

async function exportNamespace(
  db: Db,
  target: Project,
  options: ExportOptions & { namespace: string; format: FormatId },
  storedLayout: string | undefined,
): Promise<ExportedFile[]> {
  const { format } = options;
  const { sourceLang } = target;
  const keys = await readKeys(db, target, options);
  const missing = isFileFormatId(format) ? options.missing : "omit";
  const languages: LanguageEntries[] = [];
  for (const lang of options.languages) {
    const entries = await entriesOf(db, target, keys, { ...options, lang, missing });
    languages.push({ lang, entries });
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
      ...contentOf([{ lang, entries }]),
    }));
  }

  const source = keys.map(({ id: _id, meta: _meta, ...entry }) => entry);
  const files = holdsEveryLanguage(format) ? [languages] : languages.map((one) => [one]);
  return files.map((held) => ({
    name: fileNameFor(format, held[0]?.lang ?? sourceLang, sourceLang),
    format,
    ...written(() => writeLanguages(format, null, { sourceLang, source, languages: held })),
    ...contentOf(held),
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

export type PublishedContent = ExportedFile & { lang: string; namespace: string };

export async function exportForPublishing(
  db: Db,
  target: Project,
  wanted: {
    languages: readonly string[] | null;
    namespaces: readonly string[] | null;
    tags: TagFilter | null;
    onlyApproved: boolean;
    format: FormatId;
  },
  mostFiles: number,
): Promise<PublishedContent[]> {
  const known = [target.sourceLang, ...target.languages];
  const languages = known.filter((lang) => wanted.languages?.includes(lang) ?? true);
  const namespaces = (await listNamespaces(db, target))
    .map(({ namespace }) => namespace)
    .filter((namespace) => wanted.namespaces?.includes(namespace) ?? true);
  if (languages.length * namespaces.length > mostFiles) {
    throw new Refusal(409, "refusal.tooManyFilesToPublish", { max: mostFiles });
  }
  const layouts = await storedLayouts(db, target, wanted.format);
  const files: PublishedContent[] = [];
  for (const namespace of namespaces) {
    const query = {
      ...wanted,
      languages,
      namespace,
      missing: "omit",
      keepsLastApproved: true,
    } as const;
    for (const file of await exportNamespace(db, target, query, layouts.get(namespace))) {
      const name = namespace === DEFAULT_NAMESPACE ? file.name : `${namespace}/${file.name}`;
      files.push({ ...file, name, namespace, lang: file.languages[0] ?? target.sourceLang });
    }
  }
  return files;
}
