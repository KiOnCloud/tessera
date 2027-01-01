import { type Coverage, KEYS_PER_PAGE } from "@tessera/core/api";
import { nearKeys } from "@tessera/core/memory/near-keys";
import { DEFAULT_NAMESPACE, nameInProject } from "@tessera/core/namespaces";
import type { IgnoredFinding, Reading } from "@tessera/core/qa/index";
import {
  type ApprovalRequest,
  approve,
  type Cell,
  type Origin,
  saveDraft,
  sourceChanged,
  type Transition,
  type TranslationStatus,
} from "@tessera/core/status";
import type { KeyName, WebhookEvent } from "@tessera/core/webhooks";
import { and, count, desc, eq, gt, inArray, isNull, lt, ne, notExists, sql } from "drizzle-orm";
import { untranslated } from "~/i18n/text";
import type { Statement } from "../db/batch";
import { chunkRows } from "../db/chunk";
import { rejectedDraft, stringKey, translation, translationEvent, user } from "../db/schema";
import type { Db } from "../platform";
import { Refusal } from "../refusal";
import { hashSource } from "../source-hash";
import { readChecker, readIgnored } from "./checks";
import { countOpenThreads, type OpenThreads } from "./open-threads";
import type { Project } from "./projects";
import { readReadings } from "./readings";
import { afterCursor, type Cursor, matchingKeys, type StringFilter } from "./string-filter";
import { readTags } from "./tags";
import { announce } from "./webhook-events";
import { runTextBatch, SOURCE, type StoredText } from "./word-count";

const STRING_KEY_COLUMNS = 9;
const HISTORY_LIMIT = 100;
const KEYS_BESIDE = 21;

export type NewKey = {
  name: string;
  namespace?: string;
  sourceText: string;
  context?: string | null;
  maxLength?: number | null;
};

export type Key = {
  id: string;
  projectId: string;
  namespace: string;
  name: string;
  sourceText: string;
  context: string | null;
  maxLength: number | null;
  sourceHash: string;
};

export type Tile = {
  text: string;
  status: TranslationStatus;
  origin: Origin;
  stale: boolean;
  updatedBy: string | null;
};

export type StringRow = {
  id: string;
  namespace: string;
  name: string;
  sourceText: string;
  context: string | null;
  maxLength: number | null;
  tags: string[];
  tiles: Record<string, Tile>;
  ignored: Record<string, IgnoredFinding[]>;
  readings: Record<string, Reading>;
  openThreads: OpenThreads;
};

export type { Cursor } from "./string-filter";

export type StringsQuery = StringFilter & {
  cursor?: Cursor | null;
  limit?: number;
};

export type StringsPage = { rows: StringRow[]; nextCursor: Cursor | null };

export type { Coverage } from "@tessera/core/api";

export type HistoryEvent = {
  id: string;
  text: string;
  status: TranslationStatus;
  origin: Origin;
  actor: string | null;
  model: string | null;
  at: Date;
};

const liveKeyColumns = {
  id: stringKey.id,
  projectId: stringKey.projectId,
  namespace: stringKey.namespace,
  name: stringKey.name,
  sourceText: stringKey.sourceText,
  context: stringKey.context,
  maxLength: stringKey.maxLength,
  sourceHash: stringKey.sourceHash,
};

const nameOfKey = ({ name, namespace }: Key): KeyName => ({ key: name, namespace });

const sourceOf = ({ id, sourceText }: Pick<Key, "id" | "sourceText">): StoredText => ({
  keyId: id,
  lang: SOURCE,
  text: sourceText,
});

const keyEvent = (type: "key.created" | "key.updated", key: Key): WebhookEvent => ({
  type,
  data: {
    id: key.id,
    ...nameOfKey(key),
    sourceText: key.sourceText,
    context: key.context,
    maxLength: key.maxLength,
  },
});

async function toRows(projectId: string, keys: readonly NewKey[]) {
  return Promise.all(
    keys.map(async (key) => ({
      id: crypto.randomUUID(),
      projectId,
      namespace: key.namespace ?? DEFAULT_NAMESPACE,
      name: key.name,
      sourceText: key.sourceText,
      context: key.context ?? null,
      maxLength: key.maxLength ?? null,
      sourceHash: await hashSource(key.sourceText),
      deletedAt: null,
    })),
  );
}

export async function createKeys(
  db: Db,
  target: Project,
  keys: readonly NewKey[],
): Promise<number> {
  const names = new Set(
    keys.map(({ name, namespace = DEFAULT_NAMESPACE }) => nameInProject({ name, namespace })),
  );
  if (names.size !== keys.length) {
    throw new Refusal(400, "refusal.sameKeyTwice");
  }
  const rows = await toRows(target.id, keys);
  await runTextBatch(
    db,
    target,
    chunkRows(rows, STRING_KEY_COLUMNS).map((chunk) => db.insert(stringKey).values(chunk)),
    { texts: rows.map(sourceOf) },
  );
  return rows.length;
}

export async function createKey(
  db: Db,
  target: Project,
  key: NewKey,
  actorId: string | null,
  now: Date,
): Promise<Key> {
  const [existing] = await db
    .select({ ...liveKeyColumns, deletedAt: stringKey.deletedAt })
    .from(stringKey)
    .where(
      and(
        eq(stringKey.projectId, target.id),
        eq(stringKey.namespace, key.namespace ?? DEFAULT_NAMESPACE),
        eq(stringKey.name, key.name),
      ),
    );

  if (existing === undefined) {
    const [row] = await toRows(target.id, [key]);
    if (row === undefined) throw new Error("a key row was not built");
    await runTextBatch(
      db,
      target,
      [
        db.insert(stringKey).values(row),
        ...announce(db, target, { event: keyEvent("key.created", row), actorId, now }),
      ],
      { texts: [sourceOf(row)] },
    );
    return row;
  }
  if (existing.deletedAt === null) {
    throw new Refusal(409, "refusal.keyExists", { key: nameInProject(existing) });
  }
  const restored = await writeSource(db, target, existing, key, actorId, now);
  return restored.key;
}

export async function findKey(db: Db, target: Project, keyId: string): Promise<Key> {
  const [key] = await db
    .select(liveKeyColumns)
    .from(stringKey)
    .where(
      and(eq(stringKey.id, keyId), eq(stringKey.projectId, target.id), isNull(stringKey.deletedAt)),
    );
  if (key === undefined) {
    throw new Refusal(404, "refusal.keyGone");
  }
  return key;
}

async function writeSource(
  db: Db,
  target: Project,
  key: Key & { deletedAt?: Date | null },
  next: Omit<NewKey, "name">,
  actorId: string | null,
  now: Date,
): Promise<{ key: Key; sentBackToReview: number }> {
  const sourceHash = await hashSource(next.sourceText);
  const updated: Key = {
    ...key,
    sourceText: next.sourceText,
    context: next.context === undefined ? key.context : next.context,
    maxLength: next.maxLength === undefined ? key.maxLength : next.maxLength,
    sourceHash,
  };
  const statements: Statement[] = [
    db
      .update(stringKey)
      .set({
        sourceText: updated.sourceText,
        context: updated.context,
        maxLength: updated.maxLength,
        sourceHash,
        deletedAt: null,
      })
      .where(eq(stringKey.id, key.id)),
  ];
  const reborn = key.deletedAt != null;
  const touched = { texts: [sourceOf(updated)], keyIds: reborn ? [key.id] : [] };
  const reworded =
    sourceHash !== key.sourceHash ||
    updated.context !== key.context ||
    updated.maxLength !== key.maxLength;
  if (reborn || reworded) {
    const event = keyEvent(reborn ? "key.created" : "key.updated", updated);
    statements.push(...announce(db, target, { event, actorId, now }));
  }
  if (sourceHash === key.sourceHash) {
    await runTextBatch(db, target, statements, touched);
    return { key: updated, sentBackToReview: 0 };
  }

  const translations = await db.select().from(translation).where(eq(translation.keyId, key.id));
  let sentBackToReview = 0;
  for (const row of translations) {
    const result = sourceChanged(row);
    if (!result.ok || result.cell === null || result.history.length === 0) continue;
    if (row.status === "approved") sentBackToReview++;
    statements.push(
      db
        .update(translation)
        .set({
          status: result.cell.status,
          stale: result.cell.stale,
          previousSourceText: row.stale ? row.previousSourceText : key.sourceText,
        })
        .where(and(eq(translation.keyId, key.id), eq(translation.lang, row.lang))),
    );
    for (const entry of result.history) {
      statements.push(
        db.insert(translationEvent).values({
          id: crypto.randomUUID(),
          keyId: key.id,
          lang: row.lang,
          ...entry,
          actorId,
          createdAt: now,
        }),
      );
    }
  }
  await runTextBatch(db, target, statements, touched);
  return { key: updated, sentBackToReview };
}

export async function updateSource(
  db: Db,
  target: Project,
  input: { keyId: string } & Omit<NewKey, "name">,
  actorId: string | null,
  now: Date,
): Promise<{ key: Key; sentBackToReview: number }> {
  const key = await findKey(db, target, input.keyId);
  return writeSource(db, target, key, input, actorId, now);
}

export async function deleteKey(
  db: Db,
  target: Project,
  keyId: string,
  actorId: string | null,
  now: Date,
): Promise<void> {
  const key = await findKey(db, target, keyId);
  await runTextBatch(
    db,
    target,
    [
      db.update(stringKey).set({ deletedAt: now }).where(eq(stringKey.id, key.id)),
      ...announce(db, target, {
        event: { type: "key.deleted", data: { id: key.id, ...nameOfKey(key) } },
        actorId,
        now,
      }),
    ],
    { keyIds: [key.id] },
  );
}

async function readCell(db: Db, keyId: string, lang: string): Promise<Cell> {
  const [row] = await db
    .select({
      text: translation.text,
      status: translation.status,
      origin: translation.origin,
      stale: translation.stale,
    })
    .from(translation)
    .where(and(eq(translation.keyId, keyId), eq(translation.lang, lang)));
  return row ?? null;
}

export async function findKeyByName(
  db: Db,
  target: Project,
  key: { name: string; namespace: string },
): Promise<string> {
  const [found] = await db
    .select({ id: stringKey.id })
    .from(stringKey)
    .where(
      and(
        eq(stringKey.projectId, target.id),
        eq(stringKey.namespace, key.namespace),
        eq(stringKey.name, key.name),
        isNull(stringKey.deletedAt),
      ),
    );
  if (found === undefined) throw new Refusal(404, "refusal.keyGone");
  return found.id;
}

export async function readLastWriter(
  db: Db,
  at: { keyId: string; lang: string | null },
): Promise<string[]> {
  if (at.lang === null) return [];
  const [row] = await db
    .select({ id: translation.updatedBy })
    .from(translation)
    .where(and(eq(translation.keyId, at.keyId), eq(translation.lang, at.lang)));
  return row === undefined || row.id === null ? [] : [row.id];
}

async function applyTransition(
  db: Db,
  target: Project,
  key: Key,
  lang: string,
  result: Extract<Transition, { ok: true }>,
  actorId: string | null,
  now: Date,
  model: string | null = null,
): Promise<Cell> {
  const { cell, history } = result;
  if (cell === null || history.length === 0) return cell;
  const at = { keyId: key.id, lang };
  const row = { ...at, ...cell, updatedBy: actorId, updatedAt: now };
  const statements: Statement[] = [
    db
      .insert(translation)
      .values(row)
      .onConflictDoUpdate({
        target: [translation.keyId, translation.lang],
        set: { ...cell, updatedBy: actorId, updatedAt: now },
      }),
    ...history.map((entry) =>
      db
        .insert(translationEvent)
        .values({ id: crypto.randomUUID(), ...at, ...entry, actorId, createdAt: now, model }),
    ),
    ...announce(db, target, {
      event: {
        type: "translation.updated",
        data: { id: key.id, ...nameOfKey(key), lang, ...cell },
      },
      actorId,
      now,
    }),
  ];
  await runTextBatch(db, target, statements, { texts: [{ ...at, text: cell.text }] });
  return cell;
}

export function requireTargetLanguage(target: Project, lang: string): void {
  if (!target.languages.includes(lang)) {
    throw new Refusal(400, "refusal.notTargetOf", { lang, project: target.name });
  }
}

export async function saveTranslation(
  db: Db,
  target: Project,
  input: { keyId: string; lang: string; text: string; origin?: Origin; model?: string | null },
  actorId: string | null,
  now: Date,
): Promise<Cell> {
  requireTargetLanguage(target, input.lang);
  const key = await findKey(db, target, input.keyId);
  const result = saveDraft(await readCell(db, key.id, input.lang), input.text, input.origin);
  if (!result.ok) throw new Refusal(400, untranslated(result.reason));
  return applyTransition(db, target, key, input.lang, result, actorId, now, input.model ?? null);
}

export type MissingText = {
  keyId: string;
  lang: string;
  text: string;
  origin: "ai" | "memory";
  model: string | null;
  sourceHash: string;
};

export async function addMissingTranslation(
  db: Db,
  target: Project,
  { keyId, lang, text, origin, model, sourceHash }: MissingText,
  now: Date,
): Promise<boolean> {
  const key = await findKey(db, target, keyId);
  const eventId = crypto.randomUUID();
  const at = now.getTime();
  const whileMissing = sql`from string_key live
    where live.id = ${keyId} and live.source_hash = ${sourceHash} and live.deleted_at is null
      and not exists (select 1 from translation held
        where held.key_id = ${keyId} and held.lang = ${lang})`;
  const statements: Statement[] = [
    db
      .insert(translationEvent)
      .select(
        sql`select ${eventId}, live.id, ${lang}, ${text}, 'review', ${origin}, null, ${at}, 0, ${model} ${whileMissing}`,
      ),
    ...announce(db, target, {
      event: {
        type: "translation.updated",
        data: {
          id: key.id,
          ...nameOfKey(key),
          lang,
          text,
          status: "review",
          origin,
          stale: false,
        },
      },
      actorId: null,
      by: "automatic",
      when: sql`exists (select 1 ${whileMissing})`,
      now,
    }),
    db
      .insert(translation)
      .select(
        sql`select live.id, ${lang}, ${text}, 'review', ${origin}, 0, null, ${at}, null ${whileMissing}`,
      ),
  ];
  await runTextBatch(db, target, statements, { texts: [{ keyId, lang, text }] });
  const [written] = await db
    .select({ id: translationEvent.id })
    .from(translationEvent)
    .where(eq(translationEvent.id, eventId));
  return written !== undefined;
}

export async function approveTranslation(
  db: Db,
  target: Project,
  input: { keyId: string; lang: string; text?: string },
  request: Pick<ApprovalRequest, "allowed">,
  actorId: string | null,
  now: Date,
): Promise<Cell> {
  requireTargetLanguage(target, input.lang);
  const key = await findKey(db, target, input.keyId);
  const current = await readCell(db, key.id, input.lang);
  const text = input.text ?? current?.text ?? "";
  const checker = await readChecker(db, target, [key.id]);
  const blocking = checker.errors({
    keyId: key.id,
    source: key.sourceText,
    maxLength: key.maxLength,
    lang: input.lang,
    text,
  });
  const result = approve(current, { ...request, blockingErrors: blocking, text: input.text });
  if (!result.ok) {
    const status = !request.allowed ? 403 : blocking.length > 0 ? 422 : 400;
    throw new Refusal(status, untranslated(result.reason));
  }
  return applyTransition(db, target, key, input.lang, result, actorId, now);
}

export async function listStrings(
  db: Db,
  target: Project,
  query: StringsQuery = {},
): Promise<StringsPage> {
  const languages = (query.languages ?? target.languages).filter((lang) =>
    target.languages.includes(lang),
  );
  const limit = Math.min(Math.max(query.limit ?? KEYS_PER_PAGE, 1), KEYS_PER_PAGE);
  if (query.status !== undefined && languages.length === 0) {
    return { rows: [], nextCursor: null };
  }

  const conditions = [
    ...matchingKeys(target, { ...query, languages }),
    query.cursor ? afterCursor(query.cursor) : undefined,
  ];

  const keys = await db
    .select(liveKeyColumns)
    .from(stringKey)
    .where(and(...conditions))
    .orderBy(stringKey.name, stringKey.id)
    .limit(limit + 1);
  const page = keys.slice(0, limit);
  const last = page.at(-1);
  const nextCursor = keys.length > limit && last ? { name: last.name, id: last.id } : null;
  if (page.length === 0) return { rows: [], nextCursor: null };

  const keyIds = page.map((key) => key.id);
  const details = await readDetails(db, target, keyIds);
  return { rows: page.map((key) => toStringRow(key, details)), nextCursor };
}

export async function listNamedStrings(
  db: Db,
  target: Project,
  names: readonly { namespace: string; name: string }[],
): Promise<StringRow[]> {
  const wanted = JSON.stringify(names.map(({ namespace, name }) => [namespace, name]));
  const keys = await db
    .select(liveKeyColumns)
    .from(stringKey)
    .where(
      and(
        eq(stringKey.projectId, target.id),
        isNull(stringKey.deletedAt),
        sql`(${stringKey.namespace}, ${stringKey.name}) in
          (select value ->> 0, value ->> 1 from json_each(${wanted}))`,
      ),
    );
  if (keys.length === 0) return [];
  const details = await readDetails(
    db,
    target,
    keys.map(({ id }) => id),
  );
  const rows = keys.map((key) => toStringRow(key, details));
  return names.flatMap(
    ({ namespace, name }) =>
      rows.find((row) => row.namespace === namespace && row.name === name) ?? [],
  );
}

async function readTiles(
  db: Db,
  target: Project,
  keyIds: readonly string[],
): Promise<Map<string, Record<string, Tile>>> {
  const cells = await db
    .select({
      keyId: translation.keyId,
      lang: translation.lang,
      text: translation.text,
      status: translation.status,
      origin: translation.origin,
      stale: translation.stale,
      updatedBy: user.name,
    })
    .from(translation)
    .leftJoin(user, eq(user.id, translation.updatedBy))
    .where(inArray(translation.keyId, [...keyIds]));
  const tiles = new Map<string, Record<string, Tile>>();
  for (const { keyId, lang, ...tile } of cells) {
    if (!target.languages.includes(lang)) continue;
    tiles.set(keyId, { ...tiles.get(keyId), [lang]: tile });
  }
  return tiles;
}

async function readDetails(db: Db, target: Project, keyIds: readonly string[]) {
  const [tiles, tags, ignored, readings, openThreads] = await Promise.all([
    readTiles(db, target, keyIds),
    readTags(db, keyIds),
    readIgnored(db, keyIds),
    readReadings(db, keyIds),
    countOpenThreads(db, keyIds),
  ]);
  return { tiles, tags, ignored, readings, openThreads };
}

function toStringRow(
  key: Key,
  { tiles, tags, ignored, readings, openThreads }: Awaited<ReturnType<typeof readDetails>>,
): StringRow {
  return {
    id: key.id,
    namespace: key.namespace,
    name: key.name,
    sourceText: key.sourceText,
    context: key.context,
    maxLength: key.maxLength,
    tags: tags.get(key.id) ?? [],
    tiles: tiles.get(key.id) ?? {},
    ignored: ignored.get(key.id) ?? {},
    readings: readings.get(key.id) ?? {},
    openThreads: openThreads.get(key.id) ?? {},
  };
}

export async function getString(db: Db, target: Project, keyId: string): Promise<StringRow> {
  const key = await findKey(db, target, keyId);
  return toStringRow(key, await readDetails(db, target, [key.id]));
}

export type ApprovedSample = { source: string; translation: string };

export async function listApprovedSamples(
  db: Db,
  target: Project,
  at: { keyId: string; lang: string },
  limit: number,
): Promise<ApprovedSample[]> {
  return db
    .select({ source: stringKey.sourceText, translation: translation.text })
    .from(translation)
    .innerJoin(stringKey, eq(stringKey.id, translation.keyId))
    .where(
      and(
        eq(stringKey.projectId, target.id),
        isNull(stringKey.deletedAt),
        ne(stringKey.id, at.keyId),
        eq(translation.lang, at.lang),
        eq(translation.status, "approved"),
        eq(translation.stale, false),
      ),
    )
    .orderBy(desc(translation.updatedAt), stringKey.id)
    .limit(limit);
}

export type NearbyString = { key: string; source: string; translation?: string };

export async function listNearbyStrings(
  db: Db,
  target: Project,
  at: { namespace: string; name: string; lang: string },
  limit: number,
): Promise<NearbyString[]> {
  const live = and(
    eq(stringKey.projectId, target.id),
    eq(stringKey.namespace, at.namespace),
    isNull(stringKey.deletedAt),
  );
  const columns = {
    name: stringKey.name,
    source: stringKey.sourceText,
    translation: translation.text,
  };
  const approved = and(
    eq(translation.keyId, stringKey.id),
    eq(translation.lang, at.lang),
    eq(translation.status, "approved"),
    eq(translation.stale, false),
  );
  const [before, after] = await Promise.all([
    db
      .select(columns)
      .from(stringKey)
      .leftJoin(translation, approved)
      .where(and(live, lt(stringKey.name, at.name)))
      .orderBy(desc(stringKey.name))
      .limit(KEYS_BESIDE),
    db
      .select(columns)
      .from(stringKey)
      .leftJoin(translation, approved)
      .where(and(live, gt(stringKey.name, at.name)))
      .orderBy(stringKey.name)
      .limit(KEYS_BESIDE),
  ]);
  return nearKeys(at.name, [...before.reverse(), ...after], limit).map((near) => ({
    key: near.name,
    source: near.source,
    ...(near.translation === null ? {} : { translation: near.translation }),
  }));
}

export async function readPreviousVersion(
  db: Db,
  at: { keyId: string; lang: string },
): Promise<ApprovedSample | null> {
  const [row] = await db
    .select({ source: translation.previousSourceText, translation: translation.text })
    .from(translation)
    .where(
      and(
        eq(translation.keyId, at.keyId),
        eq(translation.lang, at.lang),
        eq(translation.stale, true),
      ),
    );
  return row === undefined || row.source === null
    ? null
    : { source: row.source, translation: row.translation };
}

export type MissingTile = { keyId: string; lang: string };

export async function listMissingTiles(
  db: Db,
  target: Project,
  languages: readonly string[],
  limit: number,
  { leaveRejected = false }: { leaveRejected?: boolean } = {},
): Promise<MissingTile[]> {
  const wanted = target.languages.filter((lang) => languages.includes(lang));
  const perLanguage = await Promise.all(
    wanted.map((lang) =>
      db
        .select({ keyId: stringKey.id, name: stringKey.name })
        .from(stringKey)
        .where(
          and(
            eq(stringKey.projectId, target.id),
            isNull(stringKey.deletedAt),
            notExists(
              sql`(select 1 from ${translation} where ${eq(translation.keyId, stringKey.id)} and ${eq(translation.lang, lang)})`,
            ),
            leaveRejected
              ? notExists(
                  sql`(select 1 from ${rejectedDraft} where ${and(
                    eq(rejectedDraft.keyId, stringKey.id),
                    eq(rejectedDraft.lang, lang),
                    eq(rejectedDraft.sourceHash, stringKey.sourceHash),
                  )})`,
                )
              : undefined,
          ),
        )
        .orderBy(stringKey.name, stringKey.id)
        .limit(limit),
    ),
  );
  return perLanguage
    .flatMap((keys, index) => keys.map((key) => ({ ...key, order: index })))
    .sort(
      (a, b) =>
        Number(a.name > b.name) - Number(a.name < b.name) ||
        Number(a.keyId > b.keyId) - Number(a.keyId < b.keyId) ||
        a.order - b.order,
    )
    .slice(0, limit)
    .map(({ keyId, order }) => ({ keyId, lang: wanted[order] ?? "" }));
}

export async function getCoverage(db: Db, target: Project): Promise<Coverage[]> {
  const liveKeys = and(eq(stringKey.projectId, target.id), isNull(stringKey.deletedAt));
  const [totals] = await db.select({ total: count() }).from(stringKey).where(liveKeys);
  const total = totals?.total ?? 0;
  const counts = await db
    .select({ lang: translation.lang, status: translation.status, tiles: count() })
    .from(translation)
    .innerJoin(stringKey, eq(stringKey.id, translation.keyId))
    .where(liveKeys)
    .groupBy(translation.lang, translation.status);

  return target.languages.map((lang) => {
    const tilesWith = (status: TranslationStatus) =>
      counts.find((row) => row.lang === lang && row.status === status)?.tiles ?? 0;
    const approved = tilesWith("approved");
    const review = tilesWith("review");
    return {
      lang,
      total,
      approved,
      review,
      missing: total - approved - review,
      percent: total === 0 ? 0 : Math.round((approved / total) * 100),
    };
  });
}

export async function getHistory(
  db: Db,
  target: Project,
  at: { keyId: string; lang: string },
): Promise<HistoryEvent[]> {
  const key = await findKey(db, target, at.keyId);
  return db
    .select({
      id: translationEvent.id,
      text: translationEvent.text,
      status: translationEvent.status,
      origin: translationEvent.origin,
      actor: user.name,
      model: translationEvent.model,
      at: translationEvent.createdAt,
    })
    .from(translationEvent)
    .leftJoin(user, eq(user.id, translationEvent.actorId))
    .where(and(eq(translationEvent.keyId, key.id), eq(translationEvent.lang, at.lang)))
    .orderBy(desc(translationEvent.createdAt), desc(sql`${translationEvent}.rowid`))
    .limit(HISTORY_LIMIT);
}
