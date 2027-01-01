import type {
  EveryLanguagePreview,
  FileNotes,
  ImportResult,
  SourcePreview,
  SourceResult,
  TranslationPreview,
  TranslationResult,
} from "@tessera/core/api";
import {
  diffSource,
  diffTranslations,
  type SourceDiff,
  type TranslationDiff,
} from "@tessera/core/formats/diff";
import {
  type HistoryEntry,
  sourceChanged,
  type Translation,
  type TranslationStatus,
} from "@tessera/core/status";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Statement } from "../db/batch";
import { chunkRows, chunkValues } from "../db/chunk";
import { fileLayout, stringKey, translation, translationEvent } from "../db/schema";
import type { Db } from "../platform";
import { Refusal } from "../refusal";
import { hashSource } from "../source-hash";
import { completeNewKeys } from "./auto-draft";
import { readChecker } from "./checks";
import { storedLayouts } from "./file-layouts";
import type { Project } from "./projects";
import {
  languagesInUpload,
  namespaceOf,
  notesOf,
  readUpload,
  sample,
  type UploadedFile,
} from "./uploaded-file";
import { announce } from "./webhook-events";
import { runTextBatch, SOURCE } from "./word-count";

const STRING_KEY_COLUMNS = 11;
const TRANSLATION_COLUMNS = 9;
const EVENT_COLUMNS = 9;

type EveryLanguageResult = Omit<Extract<ImportResult, { kind: "every-language" }>, "kind">;

type CellWrite = {
  keyId: string;
  lang: string;
  cell: Translation;
  history: readonly HistoryEntry[];
  updatedBy: string | null;
  updatedAt: Date;
  previousSourceText: string | null;
};

async function planSource(db: Db, target: Project, file: UploadedFile) {
  const parsed = readUpload(target, file, target.sourceLang);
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
  const layout =
    file.format === target.fileFormat && parsed.layout !== null
      ? JSON.stringify(parsed.layout)
      : null;
  const writes = rows.filter((planned) => planned.write).map((planned) => planned.row);
  const listed = diff.added.length + diff.changed.length + diff.contextChanged.length;
  return {
    parsed,
    diff,
    writes,
    rows: rows.map((planned) => planned.row),
    retranslate: new Map(
      rows.flatMap(({ row, previousSourceText }) =>
        previousSourceText === null ? [] : [[row.id, previousSourceText] as const],
      ),
    ),
    removedIds: known
      .filter((key) => key.deletedAt === null && !inFile.has(key.name))
      .map((key) => key.id),
    reborn: new Set(known.filter((key) => key.deletedAt !== null).map((key) => key.id)),
    pushedBack,
    layout,
    layoutChanged:
      writes.length > listed ||
      pushedBack.length > 0 ||
      (layout !== null &&
        layout !== (await storedLayouts(db, target, target.fileFormat)).get(namespace)),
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

function imported(
  db: Db,
  target: Project,
  file: UploadedFile,
  lang: string,
  counted: { added: number; changed: number; deleted: number },
  actorId: string | null,
  now: Date,
): Statement[] {
  if (counted.added + counted.changed + counted.deleted === 0) return [];
  const data = { file: file.filename, namespace: namespaceOf(file), lang, ...counted };
  return announce(db, target, { event: { type: "import.completed", data }, actorId, now });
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
  const counted = {
    added: plan.diff.added.length,
    changed: plan.diff.changed.length + plan.diff.contextChanged.length,
    deleted: removedIds.length,
  };
  statements.push(...imported(db, target, file, target.sourceLang, counted, actorId, now));
  await runTextBatch(db, target, statements, {
    texts: plan.writes.map(({ id, sourceText }) => ({ keyId: id, lang: SOURCE, text: sourceText })),
    keyIds: [
      ...removedIds,
      ...plan.writes.filter(({ id }) => plan.reborn.has(id)).map(({ id }) => id),
    ],
  });

  const reworded = new Set([...plan.diff.added, ...plan.diff.changed.map((change) => change.name)]);
  const filledFromMemory = await completeNewKeys(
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

type TranslationOptions = { lang: string; status: TranslationStatus };

type IncomingSource = Pick<Awaited<ReturnType<typeof planSource>>, "rows" | "retranslate">;

const NOTHING_INCOMING: IncomingSource = { rows: [], retranslate: new Map() };

function afterSourceChange(cell: Translation): Translation {
  const result = sourceChanged(cell);
  return result.ok && result.cell !== null ? result.cell : cell;
}

async function planTranslations(
  db: Db,
  target: Project,
  file: UploadedFile,
  options: TranslationOptions,
  incoming: IncomingSource = NOTHING_INCOMING,
) {
  if (!target.languages.includes(options.lang)) {
    throw new Refusal(400, "refusal.notTargetOf", { lang: options.lang, project: target.name });
  }
  const parsed = readUpload(target, file, options.lang);
  const liveKeys = and(
    eq(stringKey.projectId, target.id),
    eq(stringKey.namespace, namespaceOf(file)),
    isNull(stringKey.deletedAt),
  );
  const present = await db
    .select({
      id: stringKey.id,
      name: stringKey.name,
      source: stringKey.sourceText,
      maxLength: stringKey.maxLength,
    })
    .from(stringKey)
    .where(liveKeys);
  const arriving = new Set(incoming.rows.map((row) => row.name));
  const keys = [
    ...present.filter((key) => !arriving.has(key.name)),
    ...incoming.rows.map(({ id, name, sourceText, maxLength }) => ({
      id,
      name,
      source: sourceText,
      maxLength,
    })),
  ];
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
  const cellByKey = new Map(
    cells.map(({ keyId, ...cell }) => [
      keyId,
      incoming.retranslate.has(keyId) ? afterSourceChange(cell) : cell,
    ]),
  );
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
  { lang, status }: TranslationOptions,
): TranslationPreview {
  return {
    ...notes,
    lang,
    status,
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
  options: TranslationOptions,
): Promise<TranslationPreview> {
  const plan = await planTranslations(db, target, file, options);
  return translationPreview(notesOf(target, file, plan.parsed), plan.diff, options);
}

export async function applyTranslationImport(
  db: Db,
  target: Project,
  file: UploadedFile,
  options: TranslationOptions,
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
  const counted = {
    added: diff.added.length,
    changed: diff.changed.length + diff.statusOnly.length,
    deleted: 0,
  };
  await runTextBatch(
    db,
    target,
    [
      ...cellStatements(db, writes, actorId, now),
      ...imported(db, target, file, options.lang, counted, actorId, now),
    ],
    { texts: writes.map(({ keyId, lang, cell }) => ({ keyId, lang, text: cell.text })) },
  );
  return {
    added: diff.added.length,
    changed: diff.changed.length,
    statusOnly: diff.statusOnly.length,
    heldForReview: diff.heldForReview.length,
  };
}

export async function previewEveryLanguage(
  db: Db,
  target: Project,
  file: UploadedFile,
  options: { status: TranslationStatus },
): Promise<EveryLanguagePreview> {
  const { known, other } = languagesInUpload(target, file);
  const source = await planSource(db, target, file);
  const translations: TranslationPreview[] = [];
  for (const lang of known) {
    const chosen = { lang, status: options.status };
    const plan = await planTranslations(db, target, file, chosen, source);
    translations.push(translationPreview(notesOf(target, file, plan.parsed), plan.diff, chosen));
  }
  return {
    kind: "every-language",
    filename: file.filename,
    source: sourcePreview(notesOf(target, file, source.parsed), source.diff, source.layoutChanged),
    translations,
    otherLanguages: other,
  };
}

export async function applyEveryLanguage(
  db: Db,
  target: Project,
  file: UploadedFile,
  options: { status: TranslationStatus; deleteRemoved: boolean },
  actorId: string | null,
  now: Date,
): Promise<EveryLanguageResult> {
  const { known, other } = languagesInUpload(target, file);
  const source = await applySourceImport(db, target, file, options, actorId, now);
  const translations: EveryLanguageResult["translations"] = [];
  for (const lang of known) {
    const chosen = { lang, status: options.status };
    const result = await applyTranslationImport(db, target, file, chosen, actorId, now);
    translations.push({ lang, ...result });
  }
  return { source, translations, otherLanguages: other };
}
