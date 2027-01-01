import type {
  FileNotes,
  Sample,
  SourcePreview,
  SourceResult,
  TranslationPreview,
  TranslationResult,
} from "@tessera/core/api";
import { LOCALE, localeOf } from "@tessera/core/formats/arb";
import { adapterFor, fileNameFor, keepsItsBytes } from "@tessera/core/formats/detect";
import {
  diffSource,
  diffTranslations,
  type SourceDiff,
  type TranslationDiff,
} from "@tessera/core/formats/diff";
import { type JsonMember, textNode } from "@tessera/core/formats/json-text";
import {
  DEFAULT_LAYOUT,
  type Entry,
  type FileFormatId,
  FormatError,
  type Layout,
  type ParsedFile,
} from "@tessera/core/formats/types";
import { DEFAULT_NAMESPACE } from "@tessera/core/namespaces";
import {
  type HistoryEntry,
  sourceChanged,
  type Translation,
  type TranslationStatus,
} from "@tessera/core/status";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { untranslated } from "~/i18n/text";
import { runBatch, type Statement } from "../db/batch";
import { chunkRows, chunkValues } from "../db/chunk";
import { fileLayout, stringKey, translation, translationEvent } from "../db/schema";
import type { Db } from "../platform";
import { Refusal } from "../refusal";
import { hashSource } from "../source-hash";
import { readChecker } from "./checks";
import { listNamespaces } from "./namespaces";
import { fillFromMemory } from "./operations";
import type { Project } from "./projects";

const SAMPLE_SIZE = 100;
const STRING_KEY_COLUMNS = 11;
const TRANSLATION_COLUMNS = 9;
const EVENT_COLUMNS = 8;

export type UploadedFile = {
  filename: string;
  text: string;
  format: FileFormatId;
  namespace?: string;
};
export type {
  Sample,
  SourcePreview,
  SourceResult,
  TranslationPreview,
  TranslationResult,
} from "@tessera/core/api";

export type ExportOptions = {
  languages: readonly string[];
  onlyApproved: boolean;
  missing: "empty" | "omit";
  namespace?: string;
};

export type ExportedFile = { name: string; text: string };

type CellWrite = {
  keyId: string;
  lang: string;
  cell: Translation;
  history: readonly HistoryEntry[];
  updatedBy: string | null;
  updatedAt: Date;
  previousSourceText: string | null;
};

const sample = <Item>(items: readonly Item[]): Sample<Item> => ({
  total: items.length,
  items: items.slice(0, SAMPLE_SIZE),
});

function read(file: UploadedFile): ParsedFile & { reformatted: boolean } {
  try {
    const adapter = adapterFor(file.format);
    const parsed = adapter.parse(file.text);
    return { ...parsed, reformatted: !keepsItsBytes(adapter, file.text, parsed) };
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

function notesOf(target: Project, file: UploadedFile, parsed: ReturnType<typeof read>): FileNotes {
  return {
    filename: file.filename,
    namespace: namespaceOf(file),
    format: file.format,
    exportsAs: target.fileFormat,
    reformatted: parsed.reformatted,
    locale: localeOf(parsed.layout.head) ?? null,
  };
}

const namespaceOf = (file: UploadedFile) => file.namespace ?? DEFAULT_NAMESPACE;

async function storedLayouts(db: Db, target: Project): Promise<Map<string, string>> {
  const rows = await db
    .select({ namespace: fileLayout.namespace, layout: fileLayout.layout })
    .from(fileLayout)
    .where(and(eq(fileLayout.projectId, target.id), eq(fileLayout.format, target.fileFormat)));
  return new Map(rows.map((row) => [row.namespace, row.layout]));
}

const arbLocale = (lang: string) => textNode(lang.replaceAll("-", "_"));

function layoutOf(target: Project, stored: string | undefined): Layout {
  if (stored !== undefined) return JSON.parse(stored) as Layout;
  return target.fileFormat === "arb"
    ? { ...DEFAULT_LAYOUT, head: [[LOCALE, arbLocale(target.sourceLang)]] }
    : DEFAULT_LAYOUT;
}

async function planSource(db: Db, target: Project, file: UploadedFile) {
  const parsed = read(file);
  const namespace = namespaceOf(file);
  const known = await db
    .select({
      id: stringKey.id,
      name: stringKey.name,
      sourceText: stringKey.sourceText,
      context: stringKey.context,
      maxLength: stringKey.maxLength,
      sourceHash: stringKey.sourceHash,
      deletedAt: stringKey.deletedAt,
      position: stringKey.position,
      meta: stringKey.meta,
    })
    .from(stringKey)
    .where(and(eq(stringKey.projectId, target.id), eq(stringKey.namespace, namespace)));
  const byName = new Map(known.map((key) => [key.name, key]));
  const inFile = new Set(parsed.entries.map((entry) => entry.name));
  const diff = diffSource(
    parsed.entries,
    known.map((key) => ({ ...key, live: key.deletedAt === null })),
  );

  const rows = await Promise.all(
    parsed.entries.map(async (entry, position) => {
      const existing = byName.get(entry.name);
      const sourceHash =
        existing?.sourceText === entry.text ? existing.sourceHash : await hashSource(entry.text);
      const row = {
        id: existing?.id ?? crypto.randomUUID(),
        projectId: target.id,
        namespace,
        name: entry.name,
        sourceText: entry.text,
        context: entry.context ?? existing?.context ?? null,
        maxLength: existing?.maxLength ?? null,
        sourceHash,
        deletedAt: null,
        position,
        meta:
          file.format === "arb"
            ? entry.meta === undefined
              ? null
              : JSON.stringify(entry.meta)
            : (existing?.meta ?? null),
      };
      const settled =
        existing !== undefined &&
        existing.deletedAt === null &&
        existing.sourceHash === sourceHash &&
        existing.context === row.context &&
        existing.position === position &&
        existing.meta === row.meta;
      return {
        row,
        write: !settled,
        previousSourceText:
          existing !== undefined && existing.sourceHash !== sourceHash ? existing.sourceText : null,
      };
    }),
  );

  const outside = known.filter((key) => !inFile.has(key.name) && key.position !== null);
  const pushedBack = outside.some((key) => (key.position ?? 0) < parsed.entries.length)
    ? outside.map((key) => key.id)
    : [];
  const layout = file.format === target.fileFormat ? JSON.stringify(parsed.layout) : null;
  const writes = rows.filter((planned) => planned.write).map((planned) => planned.row);
  const listed = diff.added.length + diff.changed.length + diff.contextChanged.length;
  return {
    parsed,
    diff,
    writes,
    retranslate: new Map(
      rows.flatMap(({ row, previousSourceText }) =>
        previousSourceText === null ? [] : [[row.id, previousSourceText] as const],
      ),
    ),
    removedIds: known
      .filter((key) => key.deletedAt === null && !inFile.has(key.name))
      .map((key) => key.id),
    pushedBack,
    layout,
    layoutChanged:
      writes.length > listed ||
      pushedBack.length > 0 ||
      (layout !== null && layout !== (await storedLayouts(db, target)).get(namespace)),
  };
}

function sourcePreview(notes: FileNotes, diff: SourceDiff, layoutChanged: boolean): SourcePreview {
  return {
    ...notes,
    kind: "source",
    added: sample(diff.added),
    changed: sample(diff.changed),
    removed: sample(diff.removed),
    contextChanged: diff.contextChanged.length,
    unchanged: diff.unchanged,
    layoutChanged,
  };
}

export async function previewSourceImport(
  db: Db,
  target: Project,
  file: UploadedFile,
): Promise<SourcePreview> {
  const plan = await planSource(db, target, file);
  return sourcePreview(notesOf(target, file, plan.parsed), plan.diff, plan.layoutChanged);
}

async function staleMarks(db: Db, previousSources: ReadonlyMap<string, string>) {
  const writes: CellWrite[] = [];
  let sentBackToReview = 0;
  for (const ids of chunkValues([...previousSources.keys()])) {
    const rows = await db.select().from(translation).where(inArray(translation.keyId, ids));
    for (const { keyId, lang, updatedBy, updatedAt, previousSourceText, ...cell } of rows) {
      const result = sourceChanged(cell);
      if (!result.ok || result.cell === null || result.history.length === 0) continue;
      if (cell.status === "approved") sentBackToReview++;
      writes.push({
        keyId,
        lang,
        cell: result.cell,
        history: result.history,
        updatedBy,
        updatedAt,
        previousSourceText: cell.stale ? previousSourceText : (previousSources.get(keyId) ?? null),
      });
    }
  }
  return { writes, sentBackToReview };
}

function cellStatements(
  db: Db,
  writes: readonly CellWrite[],
  actorId: string | null,
  now: Date,
): Statement[] {
  const cells = writes.map(({ keyId, lang, cell, updatedBy, updatedAt, previousSourceText }) => ({
    keyId,
    lang,
    ...cell,
    updatedBy,
    updatedAt,
    previousSourceText,
  }));
  const events = writes.flatMap(({ keyId, lang, history }) =>
    history.map((entry) => ({
      id: crypto.randomUUID(),
      keyId,
      lang,
      ...entry,
      actorId,
      createdAt: now,
    })),
  );
  return [
    ...chunkRows(cells, TRANSLATION_COLUMNS).map((chunk) =>
      db
        .insert(translation)
        .values(chunk)
        .onConflictDoUpdate({
          target: [translation.keyId, translation.lang],
          set: {
            text: sql`excluded.text`,
            status: sql`excluded.status`,
            origin: sql`excluded.origin`,
            stale: sql`excluded.stale`,
            updatedBy: sql`excluded.updated_by`,
            updatedAt: sql`excluded.updated_at`,
            previousSourceText: sql`excluded.previous_source_text`,
          },
        }),
    ),
    ...chunkRows(events, EVENT_COLUMNS).map((chunk) => db.insert(translationEvent).values(chunk)),
  ];
}

export async function applySourceImport(
  db: Db,
  target: Project,
  file: UploadedFile,
  options: { deleteRemoved: boolean },
  actorId: string | null,
  now: Date,
): Promise<SourceResult> {
  const plan = await planSource(db, target, file);
  const stale = await staleMarks(db, plan.retranslate);
  const removedIds = options.deleteRemoved ? plan.removedIds : [];

  const statements: Statement[] = chunkRows(plan.writes, STRING_KEY_COLUMNS).map((chunk) =>
    db
      .insert(stringKey)
      .values(chunk)
      .onConflictDoUpdate({
        target: [stringKey.projectId, stringKey.namespace, stringKey.name],
        set: {
          sourceText: sql`excluded.source_text`,
          context: sql`excluded.context`,
          sourceHash: sql`excluded.source_hash`,
          deletedAt: sql`excluded.deleted_at`,
          position: sql`excluded.position`,
          meta: sql`excluded.meta`,
        },
      }),
  );
  statements.push(...cellStatements(db, stale.writes, actorId, now));
  for (const ids of chunkValues(plan.pushedBack, 1)) {
    statements.push(
      db
        .update(stringKey)
        .set({ position: sql`${stringKey.position} + ${plan.parsed.entries.length}` })
        .where(inArray(stringKey.id, ids)),
    );
  }
  for (const ids of chunkValues(removedIds, 1)) {
    statements.push(db.update(stringKey).set({ deletedAt: now }).where(inArray(stringKey.id, ids)));
  }
  if (plan.layout !== null) {
    const { layout } = plan;
    const format = target.fileFormat;
    statements.push(
      db
        .insert(fileLayout)
        .values({ projectId: target.id, namespace: namespaceOf(file), format, layout })
        .onConflictDoUpdate({
          target: [fileLayout.projectId, fileLayout.namespace],
          set: { format, layout },
        }),
    );
  }
  await runBatch(db, statements);

  const reworded = new Set([...plan.diff.added, ...plan.diff.changed.map((change) => change.name)]);
  const filledFromMemory = await fillFromMemory(
    db,
    target,
    plan.writes.filter((row) => reworded.has(row.name)).map((row) => row.id),
    { actorId, now },
  );

  return {
    added: plan.diff.added.length,
    changed: plan.diff.changed.length,
    contextChanged: plan.diff.contextChanged.length,
    deleted: removedIds.length,
    sentBackToReview: stale.sentBackToReview,
    filledFromMemory,
  };
}

async function planTranslations(
  db: Db,
  target: Project,
  file: UploadedFile,
  options: { lang: string; status: TranslationStatus },
) {
  if (!target.languages.includes(options.lang)) {
    throw new Refusal(400, "refusal.notTargetOf", { lang: options.lang, project: target.name });
  }
  const parsed = read(file);
  const liveKeys = and(
    eq(stringKey.projectId, target.id),
    eq(stringKey.namespace, namespaceOf(file)),
    isNull(stringKey.deletedAt),
  );
  const keys = await db
    .select({
      id: stringKey.id,
      name: stringKey.name,
      source: stringKey.sourceText,
      maxLength: stringKey.maxLength,
    })
    .from(stringKey)
    .where(liveKeys);
  const cells = await db
    .select({
      keyId: translation.keyId,
      text: translation.text,
      status: translation.status,
      origin: translation.origin,
      stale: translation.stale,
    })
    .from(translation)
    .innerJoin(stringKey, eq(stringKey.id, translation.keyId))
    .where(and(liveKeys, eq(translation.lang, options.lang)));
  const cellByKey = new Map(cells.map(({ keyId, ...cell }) => [keyId, cell]));
  const idByName = new Map(keys.map((key) => [key.name, key.id]));
  const keyByName = new Map(keys.map((key) => [key.name, key]));
  const checker = await readChecker(
    db,
    target,
    options.status === "approved" ? keys.map((key) => key.id) : [],
  );
  const diff = diffTranslations(
    parsed.entries,
    new Map(keys.map((key) => [key.name, { cell: cellByKey.get(key.id) ?? null }])),
    {
      ...options,
      errorsIn: (name, text) => {
        const key = keyByName.get(name);
        return key === undefined
          ? []
          : checker.errors({ ...key, keyId: key.id, lang: options.lang, text });
      },
    },
  );
  return { parsed, diff, idByName };
}

function translationPreview(
  notes: FileNotes,
  diff: TranslationDiff,
  options: { lang: string; status: TranslationStatus },
): TranslationPreview {
  return {
    ...notes,
    ...options,
    kind: "translation",
    added: sample(diff.added),
    changed: sample(diff.changed),
    statusOnly: sample(diff.statusOnly),
    heldForReview: sample(diff.heldForReview),
    unknown: sample(diff.unknown),
    blank: diff.blank.length,
    unchanged: diff.unchanged,
  };
}

export async function previewTranslationImport(
  db: Db,
  target: Project,
  file: UploadedFile,
  options: { lang: string; status: TranslationStatus },
): Promise<TranslationPreview> {
  const plan = await planTranslations(db, target, file, options);
  return translationPreview(notesOf(target, file, plan.parsed), plan.diff, options);
}

export async function applyTranslationImport(
  db: Db,
  target: Project,
  file: UploadedFile,
  options: { lang: string; status: TranslationStatus },
  actorId: string | null,
  now: Date,
): Promise<TranslationResult> {
  const { diff, idByName } = await planTranslations(db, target, file, options);
  const writes = diff.writes.flatMap(({ name, cell, history }): CellWrite[] => {
    const keyId = idByName.get(name);
    return keyId === undefined
      ? []
      : [
          {
            keyId,
            lang: options.lang,
            cell,
            history,
            updatedBy: actorId,
            updatedAt: now,
            previousSourceText: null,
          },
        ];
  });
  await runBatch(db, cellStatements(db, writes, actorId, now));
  return {
    added: diff.added.length,
    changed: diff.changed.length,
    statusOnly: diff.statusOnly.length,
    heldForReview: diff.heldForReview.length,
  };
}

export async function exportProject(
  db: Db,
  target: Project,
  options: ExportOptions,
): Promise<ExportedFile[]> {
  const unknown = options.languages.find(
    (lang) => lang !== target.sourceLang && !target.languages.includes(lang),
  );
  if (unknown !== undefined) {
    throw new Refusal(400, "refusal.notLanguageOf", { lang: unknown, project: target.name });
  }
  const present = (await listNamespaces(db, target)).map(({ namespace }) => namespace);
  const wanted = options.namespace === undefined ? present : [options.namespace];
  if (wanted.some((namespace) => !present.includes(namespace))) {
    throw new Refusal(404, "refusal.noNamespace", {
      project: target.name,
      namespace: options.namespace ?? "",
      present: present.join(", "),
    });
  }
  const layouts = await storedLayouts(db, target);
  const files: ExportedFile[] = [];
  for (const namespace of wanted) {
    const layout = layoutOf(target, layouts.get(namespace));
    for (const file of await exportNamespace(db, target, { ...options, namespace }, layout)) {
      files.push(wanted.length === 1 ? file : { ...file, name: `${namespace}/${file.name}` });
    }
  }
  return files;
}

async function exportNamespace(
  db: Db,
  target: Project,
  options: ExportOptions & { namespace: string },
  layout: Layout,
): Promise<ExportedFile[]> {
  const adapter = adapterFor(target.fileFormat);
  const liveKeys = and(
    eq(stringKey.projectId, target.id),
    eq(stringKey.namespace, options.namespace),
    isNull(stringKey.deletedAt),
  );
  const keys = await db
    .select({
      id: stringKey.id,
      name: stringKey.name,
      sourceText: stringKey.sourceText,
      context: stringKey.context,
      meta: stringKey.meta,
    })
    .from(stringKey)
    .where(liveKeys)
    .orderBy(sql`${stringKey.position} is null`, stringKey.position, stringKey.name);

  const sourceEntries = (): Entry[] =>
    keys.map((key) => ({
      name: key.name,
      text: key.sourceText,
      ...(key.context === null ? {} : { context: key.context }),
      ...(key.meta === null ? {} : { meta: JSON.parse(key.meta) as JsonMember[] }),
    }));

  const targetEntries = async (lang: string): Promise<Entry[]> => {
    const cells = await db
      .select({ keyId: translation.keyId, text: translation.text, status: translation.status })
      .from(translation)
      .innerJoin(stringKey, eq(stringKey.id, translation.keyId))
      .where(and(liveKeys, eq(translation.lang, lang)));
    const textByKey = new Map(
      cells
        .filter((cell) => !options.onlyApproved || cell.status === "approved")
        .map((cell) => [cell.keyId, cell.text]),
    );
    return keys.flatMap((key) => {
      const text = textByKey.get(key.id);
      if (text !== undefined) return [{ name: key.name, text }];
      return options.missing === "omit" ? [] : [{ name: key.name, text: "" }];
    });
  };

  const files: ExportedFile[] = [];
  for (const lang of options.languages) {
    const isSource = lang === target.sourceLang;
    const entries = isSource ? sourceEntries() : await targetEntries(lang);
    const fileLayout: Layout = isSource
      ? layout
      : {
          ...layout,
          head: layout.head
            .filter(([name]) => name === LOCALE)
            .map(([name]): JsonMember => [name, arbLocale(lang)]),
          tail: [],
        };
    try {
      files.push({
        name: fileNameFor(target.fileFormat, lang),
        text: adapter.serialize(entries, fileLayout),
      });
    } catch (error) {
      if (error instanceof FormatError) throw new Refusal(409, untranslated(error.message));
      throw error;
    }
  }
  return files;
}
