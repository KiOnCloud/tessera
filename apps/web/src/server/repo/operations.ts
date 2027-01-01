import { KEYS_PER_REQUEST, type SkipReason } from "@tessera/core/api";
import type { KEY_ACTIONS, TILE_ACTIONS } from "@tessera/core/bulk";
import { DEFAULT_NAMESPACE } from "@tessera/core/namespaces";
import type { CheckId } from "@tessera/core/qa/index";
import {
  approve,
  type Cell,
  clearTranslation,
  saveDraft,
  sendBackToReview,
  type TileStatus,
  type Transition,
  tileStatus,
} from "@tessera/core/status";
import { and, desc, eq, gt, isNull, type SQL, sql } from "drizzle-orm";
import { plansFor } from "../billing/meter";
import { runBatch, type Statement } from "../db/batch";
import {
  keyTag,
  type OperationChange,
  operation,
  operationItem,
  type StoredTile,
  stringKey,
  translation,
  translationEvent,
  user,
} from "../db/schema";
import type { Db } from "../platform";
import { Refusal } from "../refusal";
import { type Checker, readChecker } from "./checks";
import { memoryKey, type Remembered, recall } from "./memory";
import type { Project } from "./projects";
import { afterCursor, type Cursor, inJson, matchingKeys, type StringFilter } from "./string-filter";
import { planTags, readTags, spellAsProject, type TagPlan, tagStatements } from "./tags";
import { announce } from "./webhook-events";
import { runTextBatch, type Touched } from "./word-count";

export const UNDO_WINDOW_MS = 24 * 60 * 60 * 1000;
const PAYLOAD_CHARACTERS = 400_000;
const RECENT_LIMIT = 50;

export type TileAction = (typeof TILE_ACTIONS)[number];
export type KeyAction = (typeof KEY_ACTIONS)[number];

export type Selection =
  { keyIds: readonly string[] } | { filter: StringFilter; cursor: Cursor | null };

export type BulkResult = {
  changed: number;
  skipped: Partial<Record<SkipReason, number>>;
  nextCursor: Cursor | null;
};

export type OperationRef = { id: string; actorId: string | null; now: Date };

type KeyRow = {
  id: string;
  namespace: string;
  position: number | null;
  name: string;
  sourceText: string;
  sourceHash: string;
  maxLength: number | null;
};

async function selectKeys(
  db: Db,
  target: Project,
  selection: Selection,
): Promise<{ keys: KeyRow[]; nextCursor: Cursor | null }> {
  const columns = {
    id: stringKey.id,
    namespace: stringKey.namespace,
    position: stringKey.position,
    name: stringKey.name,
    sourceText: stringKey.sourceText,
    sourceHash: stringKey.sourceHash,
    maxLength: stringKey.maxLength,
  };
  if ("keyIds" in selection) {
    const keys = await db
      .select(columns)
      .from(stringKey)
      .where(
        and(
          eq(stringKey.projectId, target.id),
          isNull(stringKey.deletedAt),
          inJson(stringKey.id, selection.keyIds),
        ),
      )
      .orderBy(stringKey.name, stringKey.id);
    return { keys, nextCursor: null };
  }
  const languages = (selection.filter.languages ?? target.languages).filter((lang) =>
    target.languages.includes(lang),
  );
  const found = await db
    .select(columns)
    .from(stringKey)
    .where(
      and(
        ...matchingKeys(target, { ...selection.filter, languages }),
        selection.cursor === null ? undefined : afterCursor(selection.cursor),
      ),
    )
    .orderBy(stringKey.name, stringKey.id)
    .limit(KEYS_PER_REQUEST + 1);
  const keys = found.slice(0, KEYS_PER_REQUEST);
  const last = keys.at(-1);
  return {
    keys,
    nextCursor: found.length > KEYS_PER_REQUEST && last ? { name: last.name, id: last.id } : null,
  };
}

export async function openOperation(
  db: Db,
  target: Project,
  action: string,
  ref: OperationRef,
): Promise<void> {
  await db
    .insert(operation)
    .values({
      id: ref.id,
      projectId: target.id,
      action,
      actorId: ref.actorId,
      createdAt: ref.now,
    })
    .onConflictDoNothing();
  const [stored] = await db.select().from(operation).where(eq(operation.id, ref.id));
  if (
    stored === undefined ||
    stored.projectId !== target.id ||
    stored.actorId !== ref.actorId ||
    stored.action !== action ||
    stored.undoneAt !== null
  ) {
    throw new Refusal(409, "refusal.actionFinished");
  }
}

type PlannedTile = {
  keyId: string;
  lang: string;
  sourceHash: string;
  eventId: string;
  change: { kind: "tile"; before: StoredTile | null; after: StoredTile | null };
};

const field = (path: string) => sql.raw(`json_extract(planned.value, '$.${path}')`);

const stillAsRead = sql`exists (select 1 from string_key live
    where live.id = ${field("keyId")} and live.deleted_at is null
      and live.source_hash = ${field("sourceHash")})
  and (select json_array(held.text, held.status, held.origin, held.stale) from translation held
    where held.key_id = ${field("keyId")} and held.lang = ${field("lang")})
  is (case when ${field("change.before")} is null then null else json_array(
    ${field("change.before.text")}, ${field("change.before.status")},
    ${field("change.before.origin")}, ${field("change.before.stale")}) end)`;

const latestChange = {
  target: [operationItem.operationId, operationItem.keyId, operationItem.lang],
  set: {
    change: sql`json_set(${operationItem.change}, '$.after', json_extract(excluded.change, '$.after'))`,
  },
};

const replaceTranslation = {
  target: [translation.keyId, translation.lang],
  set: {
    text: sql`excluded.text`,
    status: sql`excluded.status`,
    origin: sql`excluded.origin`,
    stale: sql`excluded.stale`,
    updatedBy: sql`excluded.updated_by`,
    updatedAt: sql`excluded.updated_at`,
  },
};

const manyChanged = (ref: OperationRef, action: string, changed: number | SQL<number>) => ({
  event: {
    type: "bulk.changed" as const,
    data: {
      operation: ref.id,
      action,
      changed: typeof changed === "number" ? changed : 0,
    },
  },
  ...(typeof changed === "number" ? {} : { changed }),
  actorId: ref.actorId,
  now: ref.now,
});

function tileStatements(
  db: Db,
  target: Project,
  action: TileAction,
  ref: OperationRef,
  planned: readonly PlannedTile[],
): Statement[] {
  const payload = JSON.stringify(planned);
  const changed = sql<number>`(select count(*) from json_each(${payload}) planned
    where ${stillAsRead})`;
  return [
    db
      .insert(operationItem)
      .select(
        sql`select ${ref.id}, ${field("keyId")}, ${field("lang")}, ${field("change")}, null
          from json_each(${payload}) planned where ${stillAsRead}`,
      )
      .onConflictDoUpdate(latestChange),
    ...announce(db, target, manyChanged(ref, action, changed)),
    db
      .insert(translationEvent)
      .select(sql`select ${field("eventId")}, ${field("keyId")}, ${field("lang")},
        coalesce(${field("change.after.text")}, ''),
        coalesce(${field("change.after.status")}, 'review'),
        coalesce(${field("change.after.origin")}, 'human'), ${ref.actorId}, ${ref.now.getTime()},
        coalesce(${field("change.after.stale")}, 0), null
      from json_each(${payload}) planned where ${stillAsRead}`),
    db.delete(translation).where(sql`(key_id, lang) in (
      select ${field("keyId")}, ${field("lang")} from json_each(${payload}) planned
      where ${field("change.after")} is null and ${stillAsRead})`),
    db
      .insert(translation)
      .select(sql`select ${field("keyId")}, ${field("lang")}, ${field("change.after.text")},
        ${field("change.after.status")}, ${field("change.after.origin")},
        ${field("change.after.stale")}, ${field("change.after.updatedBy")},
        ${field("change.after.updatedAt")}, null
      from json_each(${payload}) planned
      where ${field("change.after")} is not null and ${stillAsRead}`)
      .onConflictDoUpdate(replaceTranslation),
  ];
}

function splitByPayload(planned: readonly PlannedTile[]): PlannedTile[][] {
  const parts: PlannedTile[][] = [];
  let size = PAYLOAD_CHARACTERS;
  for (const tile of planned) {
    const length = JSON.stringify(tile).length;
    if (size + length > PAYLOAD_CHARACTERS) {
      parts.push([]);
      size = 0;
    }
    parts.at(-1)?.push(tile);
    size += length;
  }
  return parts;
}

async function writeTiles(
  db: Db,
  target: Project,
  action: TileAction,
  ref: OperationRef,
  planned: readonly PlannedTile[],
): Promise<number> {
  for (const part of splitByPayload(planned)) {
    await runTextBatch(db, target, tileStatements(db, target, action, ref, part), {
      texts: part.flatMap(({ keyId, lang, change }) =>
        change.after === null ? [] : [{ keyId, lang, text: change.after.text }],
      ),
      keyIds: part.flatMap(({ keyId, change }) => (change.after === null ? [keyId] : [])),
    });
  }
  const wanted = JSON.stringify(planned.map(({ keyId, lang }) => [keyId, lang]));
  const [written] = await db
    .select({ tiles: sql<number>`count(*)` })
    .from(operationItem)
    .where(
      and(
        eq(operationItem.operationId, ref.id),
        sql`(${operationItem.keyId}, ${operationItem.lang}) in (
          select json_extract(value, '$[0]'), json_extract(value, '$[1]')
          from json_each(${wanted}))`,
      ),
    );
  return Number(written?.tiles ?? 0);
}

const asCell = (tile: StoredTile | null): Cell =>
  tile === null
    ? null
    : { text: tile.text, status: tile.status, origin: tile.origin, stale: tile.stale };

type TilePlan = { transition: Transition } | { skip: SkipReason };

function planTile(
  action: TileAction,
  checker: Checker,
  at: {
    key: KeyRow;
    lang: string;
    current: Cell;
    remembered: Remembered | undefined;
    checks: readonly CheckId[] | undefined;
  },
): TilePlan {
  const { current, key, lang, remembered } = at;
  const source = key.sourceText;
  const checked = (text: string) => ({
    keyId: key.id,
    source,
    maxLength: key.maxLength,
    lang,
    text,
  });
  const missing = tileStatus(current) === "missing";
  if (action === "copy-source") {
    return missing ? { transition: saveDraft(current, source) } : { skip: "has-translation" };
  }
  if (action === "memory") {
    if (!missing) return { skip: "has-translation" };
    if (remembered === undefined) return { skip: "not-in-memory" };
    if (remembered.text === null) return { skip: "differs-in-memory" };
    return checker.errors(checked(remembered.text)).length > 0
      ? { skip: "failed-check" }
      : { transition: saveDraft(current, remembered.text, "memory") };
  }
  if (current === null || missing) return { skip: "no-translation" };
  if (action === "clear") return { transition: clearTranslation(current) };
  if (action === "unapprove") return { transition: sendBackToReview(current) };
  if (action === "fix") {
    const fixed = checker.fix(checked(current.text), at.checks);
    return fixed === null ? { skip: "nothing-to-fix" } : { transition: saveDraft(current, fixed) };
  }
  if (checker.errors(checked(current.text)).length > 0) return { skip: "failed-check" };
  return { transition: approve(current, { allowed: true, blockingErrors: [] }) };
}

export async function changeTiles(
  db: Db,
  target: Project,
  input: {
    action: TileAction;
    selection: Selection;
    languages: readonly string[];
    status?: TileStatus;
    checks?: readonly CheckId[];
    dryRun: boolean;
  },
  ref: OperationRef,
): Promise<BulkResult> {
  const { keys, nextCursor } = await selectKeys(db, target, input.selection);
  const checker = await readChecker(
    db,
    target,
    keys.map((key) => key.id),
  );
  const languages = target.languages.filter((lang) => input.languages.includes(lang));
  const rows = await db
    .select()
    .from(translation)
    .where(
      and(
        inJson(
          translation.keyId,
          keys.map((key) => key.id),
        ),
        inJson(translation.lang, languages),
      ),
    );
  const held = new Map<string, StoredTile>(
    rows.map(({ keyId, lang, updatedAt, previousSourceText: _source, ...tile }) => [
      `${keyId} ${lang}`,
      { ...tile, updatedAt: updatedAt.getTime() },
    ]),
  );

  const memory =
    input.action === "memory"
      ? await recall(db, target, { hashes: keys.map((key) => key.sourceHash), languages })
      : null;

  const planned: PlannedTile[] = [];
  const skipped: BulkResult["skipped"] = {};
  const skip = (reason: SkipReason, tiles = 1) => {
    skipped[reason] = (skipped[reason] ?? 0) + tiles;
  };
  for (const key of keys) {
    for (const lang of languages) {
      const before = held.get(`${key.id} ${lang}`) ?? null;
      const current = asCell(before);
      if (input.status !== undefined && tileStatus(current) !== input.status) continue;
      const plan = planTile(input.action, checker, {
        key,
        lang,
        checks: input.checks,
        current,
        remembered: memory?.get(memoryKey(key.sourceHash, lang)),
      });
      if ("skip" in plan) {
        skip(plan.skip);
        continue;
      }
      if (!plan.transition.ok || plan.transition.history.length === 0) continue;
      const { cell } = plan.transition;
      const after =
        cell === null ? null : { ...cell, updatedBy: ref.actorId, updatedAt: ref.now.getTime() };
      planned.push({
        keyId: key.id,
        lang,
        sourceHash: key.sourceHash,
        eventId: crypto.randomUUID(),
        change: { kind: "tile", before, after },
      });
    }
  }

  if (input.dryRun || planned.length === 0) {
    return { changed: planned.length, skipped, nextCursor };
  }
  await openOperation(db, target, input.action, ref);
  const changed = await writeTiles(db, target, input.action, ref, planned);
  if (changed < planned.length) skip("changed-meanwhile", planned.length - changed);
  return { changed, skipped, nextCursor };
}

export async function fillFromMemory(
  db: Db,
  target: Project,
  keyIds: readonly string[],
  by: { actorId: string | null; now: Date },
): Promise<number> {
  if (!target.memoryFill || target.languages.length === 0) return 0;
  const ref = { ...by, id: crypto.randomUUID() };
  let filled = 0;
  for (let start = 0; start < keyIds.length; start += KEYS_PER_REQUEST) {
    const { changed } = await changeTiles(
      db,
      target,
      {
        action: "memory",
        selection: { keyIds: keyIds.slice(start, start + KEYS_PER_REQUEST) },
        languages: target.languages,
        status: "missing",
        dryRun: false,
      },
      ref,
    );
    filled += changed;
  }
  return filled;
}

const WHOLE_KEY = "";

function itemStatement(
  db: Db,
  ref: OperationRef,
  items: readonly { keyId: string; change: OperationChange }[],
): Statement {
  return db
    .insert(operationItem)
    .select(
      sql`select ${ref.id}, ${field("keyId")}, ${WHOLE_KEY}, ${field("change")}, null
        from json_each(${JSON.stringify(items)}) planned
        where exists (select 1 from string_key live
          where live.id = ${field("keyId")} and live.deleted_at is null)`,
    )
    .onConflictDoNothing();
}

async function planMove(
  db: Db,
  target: Project,
  keys: readonly KeyRow[],
  to: string,
): Promise<{ movable: KeyRow[]; skipped: BulkResult["skipped"] }> {
  const leaving = keys.filter((key) => key.namespace !== to);
  const held = await db
    .select({ name: stringKey.name })
    .from(stringKey)
    .where(
      and(
        eq(stringKey.projectId, target.id),
        eq(stringKey.namespace, to),
        inJson(
          stringKey.name,
          leaving.map((key) => key.name),
        ),
      ),
    );
  const taken = new Set(held.map(({ name }) => name));
  const movable = leaving.filter(({ name }) => {
    if (taken.has(name)) return false;
    taken.add(name);
    return true;
  });
  const already = keys.length - leaving.length;
  const blocked = leaving.length - movable.length;
  return {
    movable,
    skipped: {
      ...(already === 0 ? {} : { "already-there": already }),
      ...(blocked === 0 ? {} : { "name-taken": blocked }),
    },
  };
}

export async function changeKeys(
  db: Db,
  target: Project,
  input: {
    action: KeyAction;
    selection: Selection;
    tags: readonly string[];
    namespace?: string;
    dryRun: boolean;
  },
  ref: OperationRef,
): Promise<BulkResult> {
  const { keys, nextCursor } = await selectKeys(db, target, input.selection);
  const keyIds = keys.map((key) => key.id);

  if (input.action === "move") {
    const to = input.namespace ?? DEFAULT_NAMESPACE;
    const { movable, skipped } = await planMove(db, target, keys, to);
    if (!input.dryRun && movable.length > 0) {
      await openOperation(db, target, input.action, ref);
      await runBatch(db, [
        itemStatement(
          db,
          ref,
          movable.map(({ id, namespace, position }) => ({
            keyId: id,
            change: { kind: "moved", from: namespace, to, position },
          })),
        ),
        db
          .update(stringKey)
          .set({ namespace: to, position: null })
          .where(
            inJson(
              stringKey.id,
              movable.map((key) => key.id),
            ),
          ),
        ...announce(db, target, manyChanged(ref, input.action, movable.length)),
      ]);
    }
    return { changed: movable.length, skipped, nextCursor };
  }

  if (input.action === "delete") {
    if (input.dryRun || keys.length === 0) {
      return { changed: keys.length, skipped: {}, nextCursor };
    }
    await openOperation(db, target, input.action, ref);
    const at = ref.now.getTime();
    const statements = [
      itemStatement(
        db,
        ref,
        keyIds.map((keyId) => ({ keyId, change: { kind: "deleted", at } })),
      ),
      db
        .update(stringKey)
        .set({ deletedAt: ref.now })
        .where(and(inJson(stringKey.id, keyIds), isNull(stringKey.deletedAt))),
      ...announce(db, target, manyChanged(ref, input.action, keys.length)),
    ];
    await runTextBatch(db, target, statements, { keyIds });
    return { changed: keys.length, skipped: {}, nextCursor };
  }

  const tags =
    input.action === "tag" ? await spellAsProject(db, target, input.tags) : [...input.tags];
  const current = await readTags(db, keyIds);
  const plans: TagPlan[] = [];
  let tooMany = 0;
  for (const keyId of keyIds) {
    const plan = planTags(current.get(keyId) ?? [], {
      add: input.action === "tag" ? tags : [],
      remove: input.action === "untag" ? tags : [],
    });
    if (plan === null) tooMany += 1;
    else if (plan.added.length + plan.removed.length > 0) plans.push({ keyId, ...plan });
  }
  const skipped: BulkResult["skipped"] = tooMany === 0 ? {} : { "too-many-tags": tooMany };
  if (!input.dryRun && plans.length > 0) {
    await openOperation(db, target, input.action, ref);
    await runBatch(db, [
      itemStatement(
        db,
        ref,
        plans.map(({ keyId, added, removed }) => ({
          keyId,
          change: { kind: "tags", added, removed },
        })),
      ),
      ...tagStatements(db, target, plans),
      ...announce(db, target, manyChanged(ref, input.action, plans.length)),
    ]);
  }
  return { changed: plans.length, skipped, nextCursor };
}

export type RecentOperation = {
  id: string;
  action: string;
  actorId: string | null;
  actor: string | null;
  at: Date;
  undone: boolean;
  items: number;
};

export async function listRecentOperations(
  db: Db,
  target: Project,
  now: Date,
): Promise<RecentOperation[]> {
  const rows = await db
    .select({
      id: operation.id,
      action: operation.action,
      actorId: operation.actorId,
      actor: user.name,
      at: operation.createdAt,
      undoneAt: operation.undoneAt,
      items: sql<number>`(select count(*) from ${operationItem}
        where ${operationItem.operationId} = ${operation.id})`,
    })
    .from(operation)
    .leftJoin(user, eq(user.id, operation.actorId))
    .where(
      and(
        eq(operation.projectId, target.id),
        gt(operation.createdAt, new Date(now.getTime() - UNDO_WINDOW_MS)),
      ),
    )
    .orderBy(desc(operation.createdAt))
    .limit(RECENT_LIMIT);
  return rows
    .filter((row) => row.items > 0)
    .map(({ undoneAt, ...row }) => ({ ...row, undone: undoneAt !== null }));
}

const part = (path: string) => sql.raw(`json_extract(item.change, '$.${path}')`);

const unchangedSince = sql`case json_extract(change, '$.kind')
  when 'tile' then (select json_array(held.text, held.status, held.origin, held.stale)
      from translation held
      where held.key_id = operation_item.key_id and held.lang = operation_item.lang)
    is (case when json_extract(change, '$.after') is null then null else json_array(
      json_extract(change, '$.after.text'), json_extract(change, '$.after.status'),
      json_extract(change, '$.after.origin'), json_extract(change, '$.after.stale')) end)
  when 'deleted' then exists (select 1 from string_key gone
    where gone.id = operation_item.key_id
      and gone.deleted_at = json_extract(change, '$.at'))
  when 'moved' then exists (select 1 from string_key held
    where held.id = operation_item.key_id
      and held.namespace = json_extract(change, '$.to')
      and not exists (select 1 from string_key taken
        where taken.project_id = held.project_id and taken.name = held.name
          and taken.namespace = json_extract(change, '$.from')))
  else 1 end`;

async function textsBefore(db: Db, operationId: string): Promise<Touched> {
  if (plansFor(db) === null) return {};
  const rows = await db
    .select({
      keyId: operationItem.keyId,
      lang: operationItem.lang,
      text: sql<string | null>`json_extract(${operationItem.change}, '$.before.text')`,
    })
    .from(operationItem)
    .where(
      and(
        eq(operationItem.operationId, operationId),
        sql`json_extract(${operationItem.change}, '$.kind') in ('tile', 'deleted')`,
      ),
    );
  return {
    texts: rows.flatMap(({ text, ...at }) => (text === null ? [] : [{ ...at, text }])),
    keyIds: rows.flatMap(({ text, keyId }) => (text === null ? [keyId] : [])),
  };
}

export async function undoOperation(
  db: Db,
  target: Project,
  operationId: string,
  request: {
    actorId: string | null;
    mayUndoOthers: boolean;
    mayTranslate: (lang: string) => boolean;
  },
  now: Date,
): Promise<{ restored: number; kept: number }> {
  const [stored] = await db
    .select()
    .from(operation)
    .where(and(eq(operation.id, operationId), eq(operation.projectId, target.id)));
  if (stored === undefined) throw new Refusal(404, "refusal.actionGone");
  if (stored.actorId !== request.actorId && !request.mayUndoOthers) {
    throw new Refusal(403, "refusal.undoOthers");
  }
  if (stored.undoneAt !== null) throw new Refusal(409, "refusal.alreadyUndone");
  if (now.getTime() - stored.createdAt.getTime() > UNDO_WINDOW_MS) {
    throw new Refusal(410, "refusal.undoTooLate");
  }
  const languages = await db
    .selectDistinct({ lang: operationItem.lang })
    .from(operationItem)
    .where(eq(operationItem.operationId, operationId));
  const foreign = languages.find(({ lang }) => lang !== WHOLE_KEY && !request.mayTranslate(lang));
  if (foreign !== undefined) {
    throw new Refusal(403, "refusal.notAssigned", { lang: foreign.lang });
  }

  const at = now.getTime();
  const restoring = sql`item.operation_id = ${operationId} and item.undone_at = ${at}`;
  const statements: Statement[] = [
    db
      .update(operationItem)
      .set({ undoneAt: now })
      .where(
        and(
          eq(operationItem.operationId, operationId),
          isNull(operationItem.undoneAt),
          sql`exists (select 1 from operation open
            where open.id = ${operationId} and open.undone_at is null)`,
          sql`${unchangedSince}`,
        ),
      ),
    db
      .insert(translationEvent)
      .select(sql`select lower(hex(randomblob(16))), item.key_id, item.lang,
        coalesce(${part("before.text")}, ''), coalesce(${part("before.status")}, 'review'),
        coalesce(${part("before.origin")}, 'human'), ${request.actorId}, ${at},
        coalesce(${part("before.stale")}, 0), null
      from operation_item item where ${restoring} and ${part("kind")} = 'tile'`),
    db.delete(translation).where(sql`(key_id, lang) in (
      select item.key_id, item.lang from operation_item item
      where ${restoring} and ${part("kind")} = 'tile' and ${part("before")} is null)`),
    db
      .insert(translation)
      .select(sql`select item.key_id, item.lang, ${part("before.text")}, ${part("before.status")},
        ${part("before.origin")}, ${part("before.stale")}, ${part("before.updatedBy")},
        ${part("before.updatedAt")}, null
      from operation_item item
      where ${restoring} and ${part("kind")} = 'tile' and ${part("before")} is not null`)
      .onConflictDoUpdate(replaceTranslation),
    db
      .update(stringKey)
      .set({ deletedAt: null })
      .where(sql`id in (
      select item.key_id from operation_item item
      where ${restoring} and ${part("kind")} = 'deleted')`),
    db
      .update(stringKey)
      .set({
        namespace: sql`(select ${part("from")} from operation_item item
          where ${restoring} and item.key_id = string_key.id)`,
        position: sql`(select ${part("position")} from operation_item item
          where ${restoring} and item.key_id = string_key.id)`,
      })
      .where(sql`id in (
      select item.key_id from operation_item item
      where ${restoring} and ${part("kind")} = 'moved')`),
    db.delete(keyTag).where(sql`(key_id, tag) in (
      select item.key_id, added.value from operation_item item,
        json_each(item.change, '$.added') added
      where ${restoring} and ${part("kind")} = 'tags')`),
    db
      .insert(keyTag)
      .select(sql`select item.key_id, removed.value, ${target.id} from operation_item item,
        json_each(item.change, '$.removed') removed
      where ${restoring} and ${part("kind")} = 'tags'`)
      .onConflictDoNothing(),
    db
      .update(operation)
      .set({ undoneAt: now })
      .where(and(eq(operation.id, operationId), isNull(operation.undoneAt))),
    ...announce(
      db,
      target,
      manyChanged(
        { id: operationId, actorId: request.actorId, now },
        "undo",
        sql<number>`(select count(*) from operation_item item where ${restoring})`,
      ),
    ),
  ];
  await runTextBatch(db, target, statements, await textsBefore(db, operationId));

  const [counted] = await db
    .select({
      restored: sql<number>`count(${operationItem.undoneAt})`,
      total: sql<number>`count(*)`,
    })
    .from(operationItem)
    .where(eq(operationItem.operationId, operationId));
  const restored = Number(counted?.restored ?? 0);
  return { restored, kept: Number(counted?.total ?? 0) - restored };
}

export async function readStoredTile(
  db: Db,
  at: { keyId: string; lang: string },
): Promise<StoredTile | null> {
  const [row] = await db
    .select()
    .from(translation)
    .where(and(eq(translation.keyId, at.keyId), eq(translation.lang, at.lang)));
  if (row === undefined) return null;
  const { keyId: _keyId, lang: _lang, updatedAt, ...tile } = row;
  return { ...tile, updatedAt: updatedAt.getTime() };
}

export async function recordDraft(
  db: Db,
  target: Project,
  at: { keyId: string; lang: string },
  written: { before: StoredTile | null; after: StoredTile },
  ref: OperationRef,
): Promise<void> {
  await openOperation(db, target, "draft", ref);
  await db
    .insert(operationItem)
    .values({ operationId: ref.id, ...at, change: { kind: "tile", ...written } })
    .onConflictDoUpdate(latestChange);
}
