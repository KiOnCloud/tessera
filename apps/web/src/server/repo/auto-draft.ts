import { and, count, eq, isNull, notExists, sql } from "drizzle-orm";
import { runBatch } from "../db/batch";
import { project, rejectedDraft, stringKey, translation } from "../db/schema";
import type { Db } from "../platform";
import { reviveOrInsert } from "./jobs";
import { fillFromMemory } from "./operations";
import type { Project } from "./projects";
import { inJson } from "./string-filter";
import { isPlanLimit } from "./word-count";

export const DRAFT_JOB = "draft.missing";

const queued = (db: Db, projectId: string, now: Date) =>
  reviveOrInsert(db, {
    id: `${DRAFT_JOB}:${projectId}`,
    kind: DRAFT_JOB,
    payload: { projectId },
    runAt: now,
  });

export async function queueDrafts(db: Db, target: Project, now: Date): Promise<void> {
  if (target.autoDraft) await queued(db, target.id, now);
}

export async function queueDraftsEverywhere(db: Db, now: Date): Promise<void> {
  const rows = await db
    .select({ id: project.id })
    .from(project)
    .where(and(eq(project.autoDraft, true), isNull(project.deletedAt)));
  await runBatch(
    db,
    rows.map(({ id }) => queued(db, id, now)),
  );
}

export async function completeNewKeys(
  db: Db,
  target: Project,
  keyIds: readonly string[],
  by: { actorId: string | null; now: Date },
): Promise<number> {
  const filled = await fillFromMemory(db, target, keyIds, by).catch((error: unknown) => {
    if (isPlanLimit(error)) return 0;
    throw error;
  });
  await queueDrafts(db, target, by.now);
  return filled;
}

export async function noteRejectedDraft(
  db: Db,
  at: { keyId: string; lang: string; sourceHash: string },
  now: Date,
): Promise<void> {
  const noted = { sourceHash: at.sourceHash, rejectedAt: now };
  await db
    .insert(rejectedDraft)
    .values({ ...at, rejectedAt: now })
    .onConflictDoUpdate({ target: [rejectedDraft.keyId, rejectedDraft.lang], set: noted });
}

export async function countRejectedDrafts(db: Db, target: Project): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(rejectedDraft)
    .innerJoin(stringKey, eq(stringKey.id, rejectedDraft.keyId))
    .where(
      and(
        eq(stringKey.projectId, target.id),
        isNull(stringKey.deletedAt),
        eq(rejectedDraft.sourceHash, stringKey.sourceHash),
        inJson(rejectedDraft.lang, target.languages),
        notExists(
          db
            .select({ one: sql`1` })
            .from(translation)
            .where(
              and(
                eq(translation.keyId, rejectedDraft.keyId),
                eq(translation.lang, rejectedDraft.lang),
              ),
            ),
        ),
      ),
    );
  return row?.total ?? 0;
}
