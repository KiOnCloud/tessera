import { countWords } from "@tessera/core/words";
import { eq, type SQL, sql } from "drizzle-orm";
import { plansFor } from "../billing/meter";
import { limitsOf } from "../billing/plans";
import { runBatch, type Statement } from "../db/batch";
import { WITHIN_PLAN, wordCount, workspacePlan } from "../db/schema";
import type { Db } from "../platform";
import { Refusal } from "../refusal";

export const SOURCE = "";
const PAYLOAD_CHARACTERS = 500_000;

export type StoredText = { keyId: string; lang: string; text: string };
type Counting = { texts?: readonly StoredText[]; cells: SQL };
export type Touched = { texts?: readonly StoredText[]; keyIds?: readonly string[] };
type Place = { workspaceId: string; sourceLang: string };

const among = (column: string, values: Iterable<string>): SQL =>
  sql`${sql.raw(column)} in (select value from json_each(${JSON.stringify([...new Set(values)])}))`;

const cellsOfKeys = (keyIds: Iterable<string>): SQL => among("word_count.key_id", keyIds);

const cellsIn = (projects: SQL): SQL =>
  sql`word_count.key_id in (select id from string_key where project_id in (${projects}))`;

const planned = (path: string) => sql.raw(`json_extract(planned.value, '$.${path}')`);

const due = sql`coalesce((select word_count.words from string_key live
  join project on project.id = live.project_id and project.deleted_at is null
  where live.id = word_count.key_id and live.deleted_at is null
    and (word_count.lang = '' or (
      exists (select 1 from translation held
        where held.key_id = live.id and held.lang = word_count.lang)
      and exists (select 1 from project_language wanted
        where wanted.project_id = project.id and wanted.lang = word_count.lang)))), 0)`;

const change = (cells: SQL) =>
  sql`(select coalesce(sum(${due} - word_count.counted), 0) as words
    from word_count where ${cells}) as change`;

export function ensurePlan(db: Db, workspaceId: string, now: Date): Statement[] {
  const plans = plansFor(db);
  if (plans === null) return [];
  const { wordLimit, creditLimit, seatLimit } = limitsOf(plans.free, null);
  return [
    db
      .insert(workspacePlan)
      .values({
        workspaceId,
        planId: plans.free.id,
        wordLimit,
        creditLimit,
        seatLimit,
        countedAt: sql`case when exists (select 1 from string_key
          join project on project.id = string_key.project_id
          where project.workspace_id = ${workspaceId}) then null else ${now.getTime()} end`,
      })
      .onConflictDoNothing(),
  ];
}

const addToTotal = (db: Db, workspaceId: string, cells: SQL, { enforced }: { enforced: boolean }) =>
  db
    .update(workspacePlan)
    .set({
      words: sql`max(${workspacePlan.words} + change.words, 0)`,
      ...(enforced
        ? {
            refused: sql`case when ${workspacePlan.countedAt} is not null
              and change.words > 0
              and ${workspacePlan.words} + change.words > ${workspacePlan.wordLimit}
              then 1 else 0 end`,
          }
        : {}),
    })
    .from(change(cells))
    .where(eq(workspacePlan.workspaceId, workspaceId));

export const uncountProjects = (db: Db, workspaceId: string, projects: SQL): Statement[] =>
  plansFor(db) === null
    ? []
    : [addToTotal(db, workspaceId, cellsIn(projects), { enforced: false })];

function splitTexts(texts: readonly StoredText[], sourceLang: string): string[] {
  const parts: string[][] = [];
  let size = PAYLOAD_CHARACTERS;
  for (const entry of texts) {
    const lang = entry.lang === SOURCE ? sourceLang : entry.lang;
    const row = JSON.stringify({ ...entry, words: countWords(entry.text, lang) });
    if (size + row.length > PAYLOAD_CHARACTERS) {
      parts.push([]);
      size = 0;
    }
    parts.at(-1)?.push(row);
    size += row.length;
  }
  return parts.map((rows) => `[${rows.join(",")}]`);
}

function countStatements(
  db: Db,
  { workspaceId, sourceLang }: Place,
  { texts = [], cells }: Counting,
  options: { enforced: boolean },
): Statement[] {
  return [
    ...splitTexts(texts, sourceLang).map((part) =>
      db
        .insert(wordCount)
        .select(
          sql`select ${planned("keyId")}, ${planned("lang")}, ${planned("words")}, 0
            from json_each(${part}) planned
            where case ${planned("lang")} when '' then exists (select 1 from string_key held
                where held.id = ${planned("keyId")} and held.source_text = ${planned("text")})
              else exists (select 1 from translation held
                where held.key_id = ${planned("keyId")} and held.lang = ${planned("lang")}
                  and held.text = ${planned("text")}) end`,
        )
        .onConflictDoUpdate({
          target: [wordCount.keyId, wordCount.lang],
          set: { words: sql`excluded.words` },
        }),
    ),
    addToTotal(db, workspaceId, cells, options),
    db
      .update(wordCount)
      .set({ counted: due })
      .where(sql`${cells} and word_count.counted <> ${due}`),
  ];
}

export function isOverPlan(error: unknown): boolean {
  for (let cause = error; cause instanceof Error; cause = cause.cause) {
    const quotesTexts = cause.message.startsWith("Failed query");
    if (!quotesTexts && cause.message.includes(`constraint failed: ${WITHIN_PLAN}`)) return true;
  }
  return false;
}

export const PLAN_LIMIT = 402;
export const isPlanLimit = (error: unknown): boolean =>
  error instanceof Refusal && error.status === PLAN_LIMIT;

export const wordsRefused = (held: { words: number; wordLimit: number | null } | undefined) =>
  new Refusal(PLAN_LIMIT, "plan.refusal.words", {
    limit: held?.wordLimit ?? 0,
    used: held?.words ?? 0,
  });

async function runCounted(
  db: Db,
  place: Place,
  statements: readonly Statement[],
  counting: Counting,
): Promise<void> {
  try {
    await runBatch(db, [
      ...ensurePlan(db, place.workspaceId, new Date()),
      ...statements,
      ...countStatements(db, place, counting, { enforced: true }),
    ]);
  } catch (error) {
    if (!isOverPlan(error)) throw error;
    const [held] = await db
      .select({ words: workspacePlan.words, wordLimit: workspacePlan.wordLimit })
      .from(workspacePlan)
      .where(eq(workspacePlan.workspaceId, place.workspaceId));
    throw wordsRefused(held);
  }
}

export const countKeys = (
  db: Db,
  place: Place,
  texts: readonly StoredText[],
  keyIds: readonly string[],
): Statement[] =>
  countStatements(db, place, { texts, cells: cellsOfKeys(keyIds) }, { enforced: false });

const ofProject = (projectId: string) =>
  sql`exists (select 1 from string_key own
    where own.id = word_count.key_id and own.project_id = ${projectId})`;

export async function runTextBatch(
  db: Db,
  place: Place & { id: string },
  statements: readonly Statement[],
  { texts = [], keyIds = [] }: Touched,
): Promise<void> {
  const touched = [...texts.map(({ keyId }) => keyId), ...keyIds];
  if (plansFor(db) === null || statements.length === 0 || touched.length === 0) {
    await runBatch(db, statements);
    return;
  }
  const written = among(
    "word_count.lang",
    texts.map(({ lang }) => lang),
  );
  const own = sql`${cellsOfKeys(touched)} and ${ofProject(place.id)}`;
  const cells = keyIds.length === 0 ? sql`${own} and ${written}` : own;
  await runCounted(db, place, statements, { texts, cells });
}

export async function runLanguageBatch(
  db: Db,
  place: Place & { id: string },
  statements: readonly Statement[],
): Promise<void> {
  if (plansFor(db) === null) await runBatch(db, statements);
  else await runCounted(db, place, statements, { cells: cellsIn(sql`${place.id}`) });
}
