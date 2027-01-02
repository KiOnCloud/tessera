import type { Mistake, Reading } from "@tessera/core/qa/index";
import { and, count, eq, isNull, ne, notExists, type SQL, sql } from "drizzle-orm";
import { runBatch } from "../db/batch";
import { reading, stringKey, translation } from "../db/schema";
import type { Db } from "../platform";
import type { Project } from "./projects";
import { inJson } from "./string-filter";

export type UnreadText = {
  keyId: string;
  lang: string;
  source: string;
  text: string;
};

export async function readReadings(
  db: Db,
  keyIds: readonly string[],
): Promise<Map<string, Record<string, Reading>>> {
  const rows = await db
    .select({
      keyId: reading.keyId,
      lang: reading.lang,
      text: reading.text,
      mistakes: reading.mistakes,
    })
    .from(reading)
    .where(and(inJson(reading.keyId, keyIds), ne(reading.mistakes, [])));
  const byKey = new Map<string, Record<string, Reading>>();
  for (const { keyId, lang, ...found } of rows) {
    byKey.set(keyId, { ...byKey.get(keyId), [lang]: found });
  }
  return byKey;
}

const unreadIn = (db: Db, target: Project, languages: readonly string[]): SQL | undefined =>
  and(
    eq(stringKey.projectId, target.id),
    isNull(stringKey.deletedAt),
    inJson(
      translation.lang,
      target.languages.filter((lang) => languages.includes(lang)),
    ),
    sql`trim(${translation.text}) <> ''`,
    notExists(
      db
        .select({ one: sql`1` })
        .from(reading)
        .where(
          and(
            eq(reading.keyId, translation.keyId),
            eq(reading.lang, translation.lang),
            eq(reading.text, translation.text),
          ),
        ),
    ),
  );

export async function countUnread(
  db: Db,
  target: Project,
  languages: readonly string[],
): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(translation)
    .innerJoin(stringKey, eq(stringKey.id, translation.keyId))
    .where(unreadIn(db, target, languages));
  return row?.total ?? 0;
}

export async function listUnread(
  db: Db,
  target: Project,
  languages: readonly string[],
  { limit, skip }: { limit: number; skip: number },
): Promise<UnreadText[]> {
  return db
    .select({
      keyId: translation.keyId,
      lang: translation.lang,
      source: stringKey.sourceText,
      text: translation.text,
    })
    .from(translation)
    .innerJoin(stringKey, eq(stringKey.id, translation.keyId))
    .where(unreadIn(db, target, languages))
    .orderBy(translation.lang, stringKey.name, stringKey.id)
    .limit(limit)
    .offset(skip);
}

export async function saveReadings(
  db: Db,
  read: readonly (Omit<UnreadText, "source"> & { mistakes: readonly Mistake[] })[],
  now: Date,
): Promise<void> {
  await runBatch(
    db,
    read.map(({ keyId, lang, text, mistakes }) =>
      db
        .insert(reading)
        .select(
          sql`select id, ${lang}, ${text}, ${JSON.stringify(mistakes)}, ${now.getTime()}
            from string_key where id = ${keyId}`,
        )
        .onConflictDoUpdate({
          target: [reading.keyId, reading.lang],
          set: { text, mistakes: [...mistakes], readAt: now },
        }),
    ),
  );
}
