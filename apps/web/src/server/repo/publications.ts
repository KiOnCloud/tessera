import type { ApiPublication, ApiVersion } from "@tessera/core/api";
import { holdsEveryLanguage } from "@tessera/core/formats/file-names";
import { FORMAT_IDS, type FormatId } from "@tessera/core/formats/types";
import type { FileLoss } from "@tessera/core/formats/write-languages";
import { readTagFilter } from "@tessera/core/tags";
import { and, count, desc, eq, gt, isNull, lte, not, or, type SQL, sql } from "drizzle-orm";
import { runBatch, type Statement } from "../db/batch";
import { chunkRows } from "../db/chunk";
import {
  type PublishedFile,
  project,
  publication,
  publicationFile,
  publicationVersion,
  user,
} from "../db/schema";
import { contentTypeOf } from "../export-download";
import type { Db } from "../platform";
import type { FileStorage } from "../platform/storage";
import { Refusal } from "../refusal";
import { projectFolder } from "./deletion";
import { exportForPublishing, type PublishedContent } from "./file-export";
import { jobInsert, queueSettling } from "./jobs";
import type { Project } from "./projects";
import { inJson } from "./string-filter";
import { announce } from "./webhook-events";

export const PUBLISH_JOB = "publication.publish";
export const FORGET_JOB = "publication.delete";
export const MOST_PUBLICATIONS = 10;
export const MOST_FILES = 400;
export const VERSIONS_KEPT = 50;
export const VERSION_DAYS = 90;
export const SETTLE_MS = 3000;
const SETTLED_WITHIN_MS = 15_000;
const HELD_FOR_MS = 5 * 60_000;
const WAIT_MS = 400;
const MOST_WAITS = 12;
const DAY_MS = 24 * 60 * 60_000;
const SENDING_ENDS_WITHIN_MS = 60 * 60_000;
const SENT_AT_ONCE = 6;
const SHOWN_FILES = 20;
const FILE_COLUMNS = 3;
const SWEPT_AT_ONCE = 50;
export const NO_TEXTS = "empty";

export const PUBLISHED_FORMATS: readonly FormatId[] = FORMAT_IDS.filter(
  (format) => !holdsEveryLanguage(format),
);

type Row = typeof publication.$inferSelect;
type Version = typeof publicationVersion.$inferSelect;
type Files = { db: Db; storage: FileStorage };
type By = { by: Version["by"]; actorId: string | null; now: Date };
export type PublicationInput = Pick<
  Row,
  "name" | "format" | "languages" | "namespaces" | "tags" | "onlyApproved" | "automatic"
>;

const folderOf = ({ projectId, id }: Pick<Row, "projectId" | "id">) =>
  `${projectFolder(projectId)}/publications/${id}`;
export const placeOfFile = (of: Pick<Row, "projectId" | "id">, hash: string) =>
  `${folderOf(of)}/${hash}`;

const randomText = (bytes: number) =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(bytes))))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");

const newAddress = () => randomText(16);

async function hashOf(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

const inProject = (target: Project, id: string) =>
  and(eq(publication.projectId, target.id), eq(publication.id, id));

const gone = () => new Refusal(404, "refusal.publicationGone");

const isPinned = ({ liveVersion, latestVersion }: Row) => liveVersion !== latestVersion;
const isWaiting = ({ changes, changesPublished }: Row) => changes > changesPublished;
export const goesOutByItself = (row: Row) => row.automatic && !isPinned(row);

export const pathInAddress = (path: string) => path.split("/").map(encodeURIComponent).join("/");

function shown(row: Row, live: Version | null, origin: string): ApiPublication {
  const url = `${origin}/live/${row.address}`;
  return {
    id: row.id,
    name: row.name,
    url,
    format: row.format,
    languages: row.languages,
    namespaces: row.namespaces,
    tags: row.tags,
    onlyApproved: row.onlyApproved,
    automatic: row.automatic,
    liveVersion: row.liveVersion,
    latestVersion: row.latestVersion,
    waiting: isWaiting(row),
    publishedAt: live?.createdAt.toISOString() ?? null,
    texts: live?.texts ?? 0,
    files: (live?.files ?? []).map(({ path, lang, namespace, size }) => ({
      path,
      url: `${url}/${pathInAddress(path)}`,
      lang,
      namespace,
      size,
    })),
    leftOut: { total: row.leftOut, items: row.leftOutSample },
    problem: row.problem,
  };
}

const isLive = and(
  eq(publicationVersion.publicationId, publication.id),
  eq(publicationVersion.number, publication.liveVersion),
);

async function readShown(
  db: Db,
  where: SQL | undefined,
  origin: string,
): Promise<ApiPublication[]> {
  const rows = await db
    .select({ row: publication, live: publicationVersion })
    .from(publication)
    .leftJoin(publicationVersion, isLive)
    .where(where)
    .orderBy(publication.createdAt, publication.id);
  return rows.map(({ row, live }) => shown(row, live, origin));
}

export const listPublications = (
  db: Db,
  target: Project,
  origin: string,
): Promise<ApiPublication[]> => readShown(db, eq(publication.projectId, target.id), origin);

export async function readPublication(
  db: Db,
  target: Project,
  id: string,
  origin: string,
): Promise<ApiPublication> {
  const [found] = await readShown(db, inProject(target, id), origin);
  if (found === undefined) throw gone();
  return found;
}

export async function listVersions(
  db: Db,
  target: Project,
  id: string,
): Promise<(ApiVersion & { actor: string | null })[]> {
  const rows = await db
    .select({ version: publicationVersion, live: publication.liveVersion, actor: user.name })
    .from(publication)
    .leftJoin(publicationVersion, eq(publicationVersion.publicationId, publication.id))
    .leftJoin(user, eq(user.id, publicationVersion.actorId))
    .where(inProject(target, id))
    .orderBy(desc(publicationVersion.number))
    .limit(VERSIONS_KEPT + 1);
  if (rows.length === 0) throw gone();
  return rows.flatMap(({ version, live, actor }) =>
    version === null
      ? []
      : [
          {
            number: version.number,
            live: version.number === live,
            createdAt: version.createdAt.toISOString(),
            by: version.by,
            actor,
            texts: version.texts,
            bytes: version.bytes,
            files: version.files.length,
            changedFiles: version.changedFiles,
          },
        ],
  );
}

const notHeld = (now: Date) =>
  or(isNull(publication.heldUntil), lte(publication.heldUntil, now)) ?? sql`true`;

async function hold(db: Db, where: SQL | undefined, now: Date): Promise<Row | null> {
  const [held] = await db
    .update(publication)
    .set({ heldUntil: new Date(now.getTime() + HELD_FOR_MS) })
    .where(and(where, notHeld(now)))
    .returning();
  return held ?? null;
}

const heldBy = (row: Row) =>
  and(
    eq(publication.id, row.id),
    row.heldUntil === null
      ? isNull(publication.heldUntil)
      : eq(publication.heldUntil, row.heldUntil),
  );

async function holdPatiently(db: Db, target: Project, id: string, now: Date): Promise<Row> {
  for (let waited = 0; ; waited += 1) {
    const at = new Date(now.getTime() + waited * WAIT_MS);
    const held = await hold(db, inProject(target, id), at);
    if (held !== null) return held;
    const [found] = await db
      .select({ id: publication.id })
      .from(publication)
      .where(inProject(target, id));
    if (found === undefined) throw gone();
    if (waited === MOST_WAITS) throw new Refusal(409, "refusal.publicationBusy");
    await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
  }
}

const release = (db: Db, row: Row, set: Partial<Row> = {}) =>
  db
    .update(publication)
    .set({ ...set, heldUntil: null })
    .where(heldBy(row))
    .returning({ id: publication.id });

const readVersions = (db: Db, id: string) =>
  db
    .select()
    .from(publicationVersion)
    .where(eq(publicationVersion.publicationId, id))
    .orderBy(desc(publicationVersion.number));

type Built = { file: PublishedFile; bytes: Uint8Array<ArrayBuffer> };

async function build(contents: readonly PublishedContent[]): Promise<Built[]> {
  return Promise.all(
    contents.map(async ({ name, lang, namespace, data }) => {
      const bytes =
        typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data);
      const file = { path: name, lang, namespace, hash: await hashOf(bytes), size: bytes.length };
      return { file, bytes };
    }),
  );
}

async function send(
  { db, storage }: Files,
  row: Row,
  built: readonly Built[],
  contentType: string,
  now: Date,
): Promise<void> {
  const files = [...new Map(built.map((one) => [one.file.hash, one])).values()];
  const noted = files.map(({ file }) => ({ publicationId: row.id, hash: file.hash, sentAt: now }));
  for (const chunk of chunkRows(noted, FILE_COLUMNS)) {
    await db
      .insert(publicationFile)
      .values(chunk)
      .onConflictDoUpdate({
        target: [publicationFile.publicationId, publicationFile.hash],
        set: { sentAt: now },
      });
  }
  for (let start = 0; start < files.length; start += SENT_AT_ONCE) {
    await Promise.all(
      files
        .slice(start, start + SENT_AT_ONCE)
        .map(({ file, bytes }) => storage.put(placeOfFile(row, file.hash), { bytes, contentType })),
    );
  }
}

const sameFiles = (version: Version | undefined, format: FormatId, built: readonly Built[]) =>
  version !== undefined &&
  version.format === format &&
  version.files.length === built.length &&
  version.files.every(
    ({ path, hash }, index) => built[index]?.file.path === path && built[index]?.file.hash === hash,
  );

function changedFiles(before: Version | undefined, built: readonly Built[]): string[] {
  const known = new Map(before?.files.map(({ path, hash }) => [path, hash]));
  const now = new Set(built.map(({ file }) => file.path));
  return [
    ...built.filter(({ file }) => known.get(file.path) !== file.hash).map(({ file }) => file.path),
    ...[...known.keys()].filter((path) => !now.has(path)),
  ].slice(0, SHOWN_FILES);
}

const stillHeld = (row: Row) => sql`exists (select 1 from ${publication} where ${heldBy(row)})`;

const published = (db: Db, target: Project, row: Row, version: Version, { by, actorId, now }: By) =>
  announce(db, target, {
    event: {
      type: "publication.published",
      data: {
        id: row.id,
        name: row.name,
        version: version.number,
        texts: version.texts,
        files: version.files.length,
      },
    },
    actorId,
    by,
    now,
    when: stillHeld(row),
  });

const insertVersion = (db: Db, row: Row, version: Version) =>
  db
    .insert(publicationVersion)
    .select(
      sql`select ${version.publicationId}, ${version.number}, ${version.format},
        ${JSON.stringify(version.files)}, ${version.texts}, ${version.bytes},
        ${JSON.stringify(version.changedFiles)}, ${version.createdAt.getTime()}, ${version.by},
        ${version.actorId} where ${stillHeld(row)}`,
    )
    .returning({ number: publicationVersion.number });

async function commit(
  db: Db,
  target: Project,
  row: Row,
  version: Version,
  outcome: Partial<Row>,
  by: By,
): Promise<void> {
  const write: [ReturnType<typeof insertVersion>, ...Statement[]] = [
    insertVersion(db, row, version),
    ...published(db, target, row, version, by),
    release(db, row, { ...outcome, latestVersion: version.number, liveVersion: version.number }),
  ];
  const [written] = await db.batch(write);
  if (written.length === 0) throw new Refusal(409, "refusal.publicationBusy");
}

const leftOutOf = (losses: readonly FileLoss[]) => ({
  leftOut: losses.length,
  leftOutSample: losses.slice(0, SHOWN_FILES),
});

async function publishHeld(files: Files, target: Project, row: Row, by: By): Promise<void> {
  const { db } = files;
  const { now } = by;
  const contents = await exportForPublishing(
    db,
    target,
    { ...row, tags: row.tags === null ? null : readTagFilter(row.tags) },
    MOST_FILES,
  );
  const texts = contents.reduce((total, one) => total + one.texts, 0);
  const done = { changesPublished: row.changes, checkedAt: now, problem: null };
  if (texts === 0 && by.by === "automatic" && row.latestVersion > 0) {
    await release(db, row, { ...done, problem: NO_TEXTS });
    return;
  }
  const outcome = { ...done, ...leftOutOf(contents.flatMap(({ losses }) => losses)) };
  const built = await build(contents);
  const versions = await readVersions(db, row.id);
  const latest = versions[0];
  if (sameFiles(latest, row.format, built)) {
    await runBatch(db, [
      ...(isPinned(row) && latest !== undefined ? published(db, target, row, latest, by) : []),
      release(db, row, { ...outcome, liveVersion: row.latestVersion }),
    ]);
    return;
  }
  const stored = new Set(versions.flatMap((version) => version.files.map(({ hash }) => hash)));
  await send(
    files,
    row,
    built.filter(({ file }) => !stored.has(file.hash)),
    contentTypeOf(row.format),
    now,
  );
  const version: Version = {
    publicationId: row.id,
    number: row.latestVersion + 1,
    format: row.format,
    files: built.map(({ file }) => file),
    texts,
    bytes: built.reduce((total, { file }) => total + file.size, 0),
    changedFiles: changedFiles(latest, built),
    createdAt: now,
    by: by.by,
    actorId: by.actorId,
  };
  await commit(db, target, row, version, outcome, by);
}

async function publishOrExplain(files: Files, target: Project, row: Row, by: By): Promise<void> {
  try {
    await publishHeld(files, target, row, by);
  } catch (error) {
    await release(
      files.db,
      row,
      error instanceof Refusal
        ? { problem: error.messageIn("en"), changesPublished: row.changes, checkedAt: by.now }
        : {},
    );
    throw error;
  }
}

export async function publishNow(
  files: Files,
  target: Project,
  id: string,
  by: Omit<By, "by">,
): Promise<void> {
  const row = await holdPatiently(files.db, target, id, by.now);
  await publishOrExplain(files, target, row, {
    ...by,
    by: by.actorId === null ? "api" : "person",
  });
}

export async function publishByItself(
  files: Files,
  target: Project,
  id: string,
  now: Date,
): Promise<"done" | "busy" | "more"> {
  const row = await hold(files.db, inProject(target, id), now);
  if (row === null) {
    const [there] = await files.db
      .select({ id: publication.id })
      .from(publication)
      .where(inProject(target, id));
    return there === undefined ? "done" : "busy";
  }
  if (!goesOutByItself(row)) {
    await release(files.db, row);
    return "done";
  }
  try {
    await publishOrExplain(files, target, row, { by: "automatic", actorId: null, now });
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
  }
  const [after] = await files.db.select().from(publication).where(inProject(target, id));
  return after !== undefined && goesOutByItself(after) && isWaiting(after) ? "more" : "done";
}

export async function goBackTo(
  db: Db,
  target: Project,
  id: string,
  number: number,
  by: Omit<By, "by">,
): Promise<void> {
  const row = await holdPatiently(db, target, id, by.now);
  const [version] = await db
    .select()
    .from(publicationVersion)
    .where(and(eq(publicationVersion.publicationId, id), eq(publicationVersion.number, number)));
  if (version === undefined) {
    await release(db, row);
    throw new Refusal(404, "refusal.versionGone");
  }
  await runBatch(db, [
    ...(row.liveVersion === number
      ? []
      : published(db, target, row, version, {
          ...by,
          by: by.actorId === null ? "api" : "person",
        })),
    release(db, row, { liveVersion: number, problem: null }),
  ]);
}

export async function createPublication(
  files: Files,
  target: Project,
  input: PublicationInput,
  by: { actorId: string; now: Date },
): Promise<string> {
  const [held] = await files.db
    .select({ total: count() })
    .from(publication)
    .where(eq(publication.projectId, target.id));
  if ((held?.total ?? 0) >= MOST_PUBLICATIONS) {
    throw new Refusal(409, "refusal.tooManyPublications", { max: MOST_PUBLICATIONS });
  }
  const id = crypto.randomUUID();
  await files.db.insert(publication).values({
    ...input,
    id,
    projectId: target.id,
    address: newAddress(),
    createdAt: by.now,
    createdBy: by.actorId,
  });
  await publishNow(files, target, id, by).catch((error: unknown) => {
    if (!(error instanceof Refusal)) throw error;
  });
  return id;
}

export async function updatePublication(
  db: Db,
  target: Project,
  id: string,
  input: PublicationInput,
  now: Date,
): Promise<void> {
  const [found] = await db
    .update(publication)
    .set({ ...input, changes: sql`${publication.changes} + 1` })
    .where(inProject(target, id))
    .returning();
  if (found === undefined) throw gone();
  if (goesOutByItself(found))
    await queueSettling(db, publishJob(target, id, now), { now, withinMs: 0 });
}

export async function moveToNewAddress(db: Db, target: Project, id: string): Promise<void> {
  const moved = await db
    .update(publication)
    .set({ address: newAddress() })
    .where(inProject(target, id))
    .returning({ id: publication.id });
  if (moved.length === 0) throw gone();
}

export async function deletePublication(
  db: Db,
  target: Project,
  id: string,
  now: Date,
): Promise<void> {
  const [found] = await db
    .select({ id: publication.id })
    .from(publication)
    .where(inProject(target, id));
  if (found === undefined) throw gone();
  await runBatch(db, [
    jobInsert(db, {
      id: `${FORGET_JOB}:${id}`,
      kind: FORGET_JOB,
      payload: { projectId: target.id, publicationId: id },
      runAt: now,
    }),
    db.delete(publication).where(inProject(target, id)),
  ]);
}

export async function removePublishedFiles(
  storage: FileStorage,
  at: { projectId: string; id: string },
): Promise<void> {
  await storage.removeUnder(folderOf(at));
}

const publishJob = (target: Pick<Project, "id">, id: string, runAt: Date) => ({
  id: `${PUBLISH_JOB}:${id}`,
  kind: PUBLISH_JOB,
  payload: { projectId: target.id, publicationId: id },
  runAt,
});

const afterSettling = (now: Date) => new Date(now.getTime() + SETTLE_MS);

export async function noteChange(db: Db, target: Pick<Project, "id">, now: Date): Promise<boolean> {
  const rows = await db
    .update(publication)
    .set({ changes: sql`${publication.changes} + 1` })
    .where(eq(publication.projectId, target.id))
    .returning();
  const waiting = rows.filter(goesOutByItself);
  for (const { id } of waiting) {
    await queueSettling(db, publishJob(target, id, afterSettling(now)), {
      now,
      withinMs: SETTLED_WITHIN_MS,
    });
  }
  return waiting.length > 0;
}

export async function queueOverdue(db: Db, now: Date): Promise<void> {
  const rows = await db
    .select({ id: publication.id, projectId: publication.projectId })
    .from(publication)
    .innerJoin(project, eq(project.id, publication.projectId))
    .where(
      and(
        isNull(project.deletedAt),
        eq(publication.automatic, true),
        eq(publication.liveVersion, publication.latestVersion),
        or(
          sql`${publication.changes} > ${publication.changesPublished}`,
          isNull(publication.checkedAt),
          lte(publication.checkedAt, new Date(now.getTime() - DAY_MS)),
        ),
      ),
    );
  for (const { id, projectId } of rows) {
    await queueSettling(db, publishJob({ id: projectId }, id, now), { now, withinMs: 0 });
  }
}

function outdated(row: Row, versions: readonly Version[], now: Date): number[] {
  const oldest = now.getTime() - VERSION_DAYS * DAY_MS;
  return versions.flatMap(({ number }, index) => {
    const replacedAt = versions[index - 1]?.createdAt.getTime();
    const isOld = index >= VERSIONS_KEPT || (replacedAt !== undefined && replacedAt < oldest);
    return isOld && number !== row.liveVersion ? [number] : [];
  });
}

async function sweepOne({ db, storage }: Files, row: Row, now: Date): Promise<void> {
  const versions = await readVersions(db, row.id);
  const old = new Set(outdated(row, versions, now));
  const needed = versions
    .filter(({ number }) => !old.has(number))
    .flatMap(({ files }) => files.map(({ hash }) => hash));
  const unused = await db
    .select({ hash: publicationFile.hash })
    .from(publicationFile)
    .where(
      and(
        eq(publicationFile.publicationId, row.id),
        lte(publicationFile.sentAt, new Date(now.getTime() - SENDING_ENDS_WITHIN_MS)),
        not(inJson(publicationFile.hash, needed)),
      ),
    );
  const hashes = unused.map(({ hash }) => hash);
  await db
    .delete(publicationVersion)
    .where(
      and(
        eq(publicationVersion.publicationId, row.id),
        sql`${publicationVersion.number} in (select value from json_each(${JSON.stringify([...old])}))`,
      ),
    );
  await storage.remove(hashes.map((hash) => placeOfFile(row, hash)));
  await db
    .delete(publicationFile)
    .where(and(eq(publicationFile.publicationId, row.id), inJson(publicationFile.hash, hashes)));
}

export async function sweepPublications(
  files: Files,
  now: Date,
  after: string,
): Promise<string | null> {
  const rows = await files.db
    .select({ id: publication.id })
    .from(publication)
    .where(gt(publication.id, after))
    .orderBy(publication.id)
    .limit(SWEPT_AT_ONCE);
  for (const { id } of rows) {
    const row = await hold(files.db, eq(publication.id, id), now);
    if (row === null) continue;
    try {
      await sweepOne(files, row, now);
    } finally {
      await release(files.db, row);
    }
  }
  return rows.length < SWEPT_AT_ONCE ? null : (rows.at(-1)?.id ?? null);
}

export type LivePublication = {
  id: string;
  projectId: string;
  sourceLang: string;
  format: FormatId;
  version: number;
  publishedAt: string;
  files: PublishedFile[];
};

export async function readLive(db: Db, address: string): Promise<LivePublication | null> {
  const [found] = await db
    .select({
      id: publication.id,
      projectId: publication.projectId,
      sourceLang: project.sourceLang,
      live: publicationVersion,
    })
    .from(publication)
    .innerJoin(project, eq(project.id, publication.projectId))
    .innerJoin(publicationVersion, isLive)
    .where(and(eq(publication.address, address), isNull(project.deletedAt)));
  if (found === undefined) return null;
  const { live, ...at } = found;
  return {
    ...at,
    format: live.format,
    version: live.number,
    publishedAt: live.createdAt.toISOString(),
    files: live.files,
  };
}
