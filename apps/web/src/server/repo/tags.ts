import { foldTag, TAGS_PER_KEY, TAGS_PER_PROJECT } from "@tessera/core/tags";
import { and, asc, count, eq, isNull, sql } from "drizzle-orm";
import { runBatch, type Statement } from "../db/batch";
import { keyTag, stringKey } from "../db/schema";
import type { Db } from "../platform";
import { Refusal } from "../refusal";
import type { Project } from "./projects";
import { inJson } from "./string-filter";

export type TagCount = { tag: string; keys: number };

export async function readTags(db: Db, keyIds: readonly string[]): Promise<Map<string, string[]>> {
  const rows = await db
    .select({ keyId: keyTag.keyId, tag: keyTag.tag })
    .from(keyTag)
    .where(inJson(keyTag.keyId, keyIds))
    .orderBy(asc(sql`lower(${keyTag.tag})`));
  const tags = new Map<string, string[]>();
  for (const { keyId, tag } of rows) tags.set(keyId, [...(tags.get(keyId) ?? []), tag]);
  return tags;
}

export async function listTags(db: Db, target: Project): Promise<TagCount[]> {
  return db
    .select({ tag: keyTag.tag, keys: count() })
    .from(keyTag)
    .innerJoin(stringKey, eq(stringKey.id, keyTag.keyId))
    .where(and(eq(keyTag.projectId, target.id), isNull(stringKey.deletedAt)))
    .groupBy(keyTag.tag)
    .orderBy(asc(sql`lower(${keyTag.tag})`));
}

export async function spellAsProject(
  db: Db,
  target: Project,
  tags: readonly string[],
): Promise<string[]> {
  const known = await db
    .selectDistinct({ tag: keyTag.tag })
    .from(keyTag)
    .where(eq(keyTag.projectId, target.id));
  const spelling = new Map(known.map(({ tag }) => [foldTag(tag), tag]));
  const added = tags.filter((tag) => !spelling.has(foldTag(tag)));
  if (spelling.size + added.length > TAGS_PER_PROJECT) {
    throw new Refusal(400, `A project has at most ${TAGS_PER_PROJECT} tags.`);
  }
  return tags.map((tag) => spelling.get(foldTag(tag)) ?? tag);
}

export type TagPlan = { keyId: string; added: string[]; removed: string[] };

export function planTags(
  current: readonly string[],
  change: { add: readonly string[]; remove: readonly string[] },
): { added: string[]; removed: string[] } | null {
  const has = new Set(current.map(foldTag));
  const unwanted = new Set(change.remove.map(foldTag));
  const added = change.add.filter((tag) => !has.has(foldTag(tag)));
  const removed = current.filter((tag) => unwanted.has(foldTag(tag)));
  return current.length + added.length - removed.length > TAGS_PER_KEY ? null : { added, removed };
}

export function tagStatements(db: Db, target: Project, plans: readonly TagPlan[]): Statement[] {
  const payload = JSON.stringify(plans);
  return [
    db.delete(keyTag).where(sql`(key_id, lower(tag)) in (
      select json_extract(plan.value, '$.keyId'), lower(removed.value)
      from json_each(${payload}) plan, json_each(plan.value, '$.removed') removed)`),
    db
      .insert(keyTag)
      .select(sql`select json_extract(plan.value, '$.keyId'), added.value, ${target.id}
      from json_each(${payload}) plan, json_each(plan.value, '$.added') added
      where true`)
      .onConflictDoNothing(),
  ];
}

export async function replaceKeyTags(
  db: Db,
  target: Project,
  keyId: string,
  tags: readonly string[],
): Promise<void> {
  const current = (await readTags(db, [keyId])).get(keyId) ?? [];
  const wanted = await spellAsProject(db, target, tags);
  const kept = new Set(wanted.map(foldTag));
  const plan = planTags(current, {
    add: wanted,
    remove: current.filter((tag) => !kept.has(foldTag(tag))),
  });
  if (plan === null) throw new Refusal(400, `A key has at most ${TAGS_PER_KEY} tags.`);
  if (plan.added.length + plan.removed.length === 0) return;
  await runBatch(db, tagStatements(db, target, [{ keyId, ...plan }]));
}
