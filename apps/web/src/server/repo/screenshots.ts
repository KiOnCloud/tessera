import type { ApiScreenshot } from "@tessera/core/api";
import { PICTURES_PER_KEY, type PictureShape } from "@tessera/core/picture";
import { and, count, desc, eq, isNotNull, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { runBatch } from "../db/batch";
import { project, screenshot, stringKey } from "../db/schema";
import type { Db } from "../platform";
import type { FileStorage, StoredFile } from "../platform/storage";
import { Refusal } from "../refusal";
import { projectFolder } from "./deletion";
import { reviveOrInsert } from "./jobs";
import type { Project } from "./projects";
import { inJson } from "./string-filter";
import { findKey } from "./strings";

export const DESCRIBE_JOB = "screenshot.describe";
export const PICTURES_PER_PROJECT = 2000;
const MOST_ATTEMPTS = 3;
const LARGEST_SIDE_FOR_AI = 8000;
const UPLOAD_ENDS_WITHIN_MS = 60 * 60_000;
const SWEPT_AT_ONCE = 200;

type Row = typeof screenshot.$inferSelect;
export type NewPicture = { name: string; bytes: Uint8Array<ArrayBuffer>; shape: PictureShape };

const placeOf = ({ projectId, id }: Pick<Row, "projectId" | "id">) =>
  `${projectFolder(projectId)}/screenshots/${id}`;

const shown = (row: Omit<Row, "projectId" | "keyId">): ApiScreenshot => ({
  id: row.id,
  name: row.name,
  contentType: row.contentType,
  size: row.size,
  width: row.width,
  height: row.height,
  description: row.description || null,
  createdAt: row.createdAt.toISOString(),
});

const ofKey = (keyId: string) => eq(screenshot.keyId, keyId);
const newestFirst = [desc(screenshot.createdAt), desc(screenshot.id)];

async function countWhere(db: Db, where: ReturnType<typeof eq>): Promise<number> {
  const [row] = await db.select({ total: count() }).from(screenshot).where(where);
  return row?.total ?? 0;
}

export async function listScreenshots(
  db: Db,
  target: Project,
  keyId: string,
): Promise<ApiScreenshot[]> {
  await findKey(db, target, keyId);
  const rows = await db
    .select()
    .from(screenshot)
    .where(ofKey(keyId))
    .orderBy(...newestFirst);
  return rows.map(shown);
}

const keyIsFull = () => new Refusal(409, "refusal.tooManyScreenshots", { max: PICTURES_PER_KEY });

async function forget(
  db: Db,
  storage: FileStorage,
  rows: readonly Pick<Row, "projectId" | "id">[],
) {
  await storage.remove(rows.map(placeOf));
  await db.delete(screenshot).where(
    inJson(
      screenshot.id,
      rows.map(({ id }) => id),
    ),
  );
}

export async function addScreenshot(
  { db, storage }: { db: Db; storage: FileStorage },
  target: Project,
  keyId: string,
  { name, bytes, shape }: NewPicture,
  by: { actorId: string | null; now: Date },
): Promise<ApiScreenshot> {
  await findKey(db, target, keyId);
  if ((await countWhere(db, ofKey(keyId))) >= PICTURES_PER_KEY) throw keyIsFull();
  if ((await countWhere(db, eq(screenshot.projectId, target.id))) >= PICTURES_PER_PROJECT) {
    throw new Refusal(409, "refusal.projectFullOfScreenshots", { max: PICTURES_PER_PROJECT });
  }
  const entry = { id: crypto.randomUUID(), projectId: target.id };
  await db.insert(screenshot).values({
    ...entry,
    name,
    contentType: shape.type,
    size: bytes.byteLength,
    width: shape.width,
    height: shape.height,
    addedBy: by.actorId,
    createdAt: by.now,
  });
  await storage.put(placeOf(entry), { bytes, contentType: shape.type });
  const others = sql`(select count(*) from ${screenshot} as other where other.key_id = ${keyId})`;
  const [added] = await db
    .update(screenshot)
    .set({ keyId })
    .where(
      and(
        eq(screenshot.id, entry.id),
        sql`${others} < ${PICTURES_PER_KEY}`,
        sql`exists (select 1 from ${stringKey} where ${stringKey.id} = ${keyId} and ${stringKey.deletedAt} is null)`,
      ),
    )
    .returning();
  if (added === undefined) {
    await forget(db, storage, [entry]);
    await findKey(db, target, keyId);
    throw keyIsFull();
  }
  await queueDescribing(db, target, by.now);
  return shown(added);
}

async function findScreenshot(db: Db, target: Project, id: string): Promise<Row> {
  const [found] = await db
    .select({ row: screenshot })
    .from(screenshot)
    .innerJoin(stringKey, eq(stringKey.id, screenshot.keyId))
    .where(
      and(eq(screenshot.id, id), eq(screenshot.projectId, target.id), isNull(stringKey.deletedAt)),
    );
  if (found === undefined) throw new Refusal(404, "refusal.screenshotGone");
  return found.row;
}

export async function readScreenshot(
  { db, storage }: { db: Db; storage: FileStorage },
  target: Project,
  id: string,
): Promise<{ about: ApiScreenshot; file: StoredFile }> {
  const found = await findScreenshot(db, target, id);
  const file = await storage.get(placeOf(found));
  if (file === null) throw new Refusal(404, "refusal.screenshotGone");
  return { about: shown(found), file };
}

export async function deleteScreenshot(
  { db, storage }: { db: Db; storage: FileStorage },
  target: Project,
  id: string,
): Promise<void> {
  const found = await findScreenshot(db, target, id);
  await db.update(screenshot).set({ keyId: null }).where(eq(screenshot.id, found.id));
  await forget(db, storage, [found]);
}

export async function sweepScreenshots(
  db: Db,
  storage: FileStorage,
  now: Date,
): Promise<"done" | "again"> {
  const rows = await db
    .select({ id: screenshot.id, projectId: screenshot.projectId })
    .from(screenshot)
    .where(
      and(
        isNull(screenshot.keyId),
        lt(screenshot.createdAt, new Date(now.getTime() - UPLOAD_ENDS_WITHIN_MS)),
      ),
    )
    .limit(SWEPT_AT_ONCE);
  if (rows.length === 0) return "done";
  await forget(db, storage, rows);
  return rows.length < SWEPT_AT_ONCE ? "done" : "again";
}

const describing = (db: Db, projectId: string, now: Date) =>
  reviveOrInsert(db, {
    id: `${DESCRIBE_JOB}:${projectId}`,
    kind: DESCRIBE_JOB,
    payload: { projectId },
    runAt: now,
  });

async function queueDescribing(db: Db, target: Project, now: Date): Promise<void> {
  if (target.showsScreensToAi) await describing(db, target.id, now);
}

const undescribed = and(
  isNotNull(screenshot.keyId),
  isNull(stringKey.deletedAt),
  lte(screenshot.width, LARGEST_SIDE_FOR_AI),
  lte(screenshot.height, LARGEST_SIDE_FOR_AI),
  or(
    isNull(screenshot.describedFor),
    and(
      sql`coalesce(${screenshot.description}, '') = ''`,
      ne(screenshot.describedFor, stringKey.sourceHash),
    ),
    and(isNull(screenshot.description), lt(screenshot.attempts, MOST_ATTEMPTS)),
  ),
);

export type Undescribed = {
  id: string;
  projectId: string;
  key: string;
  sourceText: string;
  sourceHash: string;
  context: string | null;
};

export const listUndescribed = (db: Db, target: Project, limit: number): Promise<Undescribed[]> =>
  db
    .select({
      id: screenshot.id,
      projectId: screenshot.projectId,
      key: stringKey.name,
      sourceText: stringKey.sourceText,
      sourceHash: stringKey.sourceHash,
      context: stringKey.context,
    })
    .from(screenshot)
    .innerJoin(stringKey, eq(stringKey.id, screenshot.keyId))
    .where(and(eq(screenshot.projectId, target.id), undescribed))
    .orderBy(...newestFirst)
    .limit(limit);

export const readPictureOf = (storage: FileStorage, at: Undescribed): Promise<StoredFile | null> =>
  storage.get(placeOf(at));

export async function saveDescription(
  db: Db,
  at: Undescribed,
  description: string | null,
): Promise<void> {
  await db
    .update(screenshot)
    .set({
      description,
      describedFor: at.sourceHash,
      attempts: sql`case when ${screenshot.describedFor} = ${at.sourceHash}
        then ${screenshot.attempts} else 0 end + 1`,
    })
    .where(eq(screenshot.id, at.id));
}

export async function queueDescribingEverywhere(db: Db, now: Date): Promise<void> {
  const rows = await db
    .selectDistinct({ id: project.id })
    .from(project)
    .innerJoin(screenshot, eq(screenshot.projectId, project.id))
    .innerJoin(stringKey, eq(stringKey.id, screenshot.keyId))
    .where(and(eq(project.showsScreensToAi, true), isNull(project.deletedAt), undescribed));
  await runBatch(
    db,
    rows.map(({ id }) => describing(db, id, now)),
  );
}

export async function saveShowsScreensToAi(
  db: Db,
  target: Project,
  showsScreensToAi: boolean,
  now: Date,
): Promise<void> {
  await db.update(project).set({ showsScreensToAi }).where(eq(project.id, target.id));
  if (!showsScreensToAi) return;
  await db
    .update(screenshot)
    .set({ describedFor: null, attempts: 0 })
    .where(and(eq(screenshot.projectId, target.id), isNull(screenshot.description)));
  await describing(db, target.id, now);
}

export async function describedScreens(db: Db, keyId: string, limit: number): Promise<string[]> {
  const rows = await db
    .select({ description: screenshot.description })
    .from(screenshot)
    .where(and(ofKey(keyId), ne(screenshot.description, "")))
    .orderBy(...newestFirst)
    .limit(limit);
  return rows.flatMap(({ description }) => description ?? []);
}
