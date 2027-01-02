import { type CommentPart, commentParts, MAX_ANSWERS, WHOLE_STRING } from "@tessera/core/comments";
import type { KeyName } from "@tessera/core/webhooks";
import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  isNotNull,
  isNull,
  lt,
  ne,
  notExists,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { runBatch, type Statement } from "../db/batch";
import { comment, notification, projectLanguage, stringKey, user } from "../db/schema";
import type { Db } from "../platform";
import { Refusal } from "../refusal";
import type { Project } from "./projects";
import { inJson } from "./string-filter";
import { findKey, requireTargetLanguage } from "./strings";

const THREADS_AT_ONCE = 50;

export type Author = { kind: "person"; id: string } | { kind: "key"; name: string };
export type Speaker = { kind: "person"; name: string | null } | { kind: "key"; name: string };
export type ShownPart =
  { kind: "text"; text: string } | { kind: "person"; name: string | null; you: boolean };

export type CommentView = {
  id: string;
  by: Speaker;
  yours: boolean;
  parts: ShownPart[];
  createdAt: Date;
  editedAt: Date | null;
};

export type Thread = {
  id: string;
  keyId: string;
  key: string;
  namespace: string;
  lang: string | null;
  closedAt: Date | null;
  closedBy: Speaker | null;
  comments: CommentView[];
};

export type ThreadPlace = { at: number; id: string };
export type ThreadsPage = { threads: Thread[]; next: ThreadPlace | null };

export type ThreadQuery = {
  keyId?: string;
  threadId?: string;
  lang?: string;
  state?: "open" | "closed";
  cursor?: ThreadPlace | null;
  limit?: number;
};

export type StoredComment = typeof comment.$inferSelect;
export type FoundComment = StoredComment & KeyName;

const isFirst = isNull(comment.threadId);

export const inLivePlace = (db: Db): SQL | undefined =>
  and(
    isNull(stringKey.deletedAt),
    or(
      isNull(comment.lang),
      exists(
        db
          .select({ one: sql`1` })
          .from(projectLanguage)
          .where(
            and(
              eq(projectLanguage.projectId, comment.projectId),
              eq(projectLanguage.lang, comment.lang),
            ),
          ),
      ),
    ),
  );

export async function namesOf(
  db: Db,
  rows: readonly StoredComment[],
): Promise<ReadonlyMap<string, string>> {
  const ids = new Set<string>();
  for (const row of rows) {
    for (const id of [row.authorId, row.closedById]) if (id !== null) ids.add(id);
    for (const part of commentParts(row.text)) if (part.kind === "person") ids.add(part.id);
  }
  if (ids.size === 0) return new Map();
  const people = await db
    .select({ id: user.id, name: user.name })
    .from(user)
    .where(inJson(user.id, [...ids]));
  return new Map(people.map(({ id, name }) => [id, name]));
}

export function speakerOf(
  by: { id: string | null; key: string | null },
  names: ReadonlyMap<string, string>,
): Speaker {
  if (by.key !== null) return { kind: "key", name: by.key };
  return { kind: "person", name: by.id === null ? null : (names.get(by.id) ?? null) };
}

export const shownParts = (
  stored: string,
  names: ReadonlyMap<string, string>,
  readerId: string | null,
): ShownPart[] =>
  commentParts(stored).map((part: CommentPart) =>
    part.kind === "text"
      ? part
      : { kind: "person", name: names.get(part.id) ?? null, you: part.id === readerId },
  );

export async function listThreads(
  db: Db,
  target: Project,
  query: ThreadQuery,
  readerId: string | null,
): Promise<ThreadsPage> {
  const limit = query.limit ?? THREADS_AT_ONCE;
  const { cursor } = query;
  const before = cursor ? new Date(cursor.at) : null;
  const firsts = await db
    .select({ comment, key: stringKey.name, namespace: stringKey.namespace })
    .from(comment)
    .innerJoin(stringKey, eq(stringKey.id, comment.keyId))
    .where(
      and(
        eq(comment.projectId, target.id),
        isFirst,
        inLivePlace(db),
        query.keyId === undefined ? undefined : eq(comment.keyId, query.keyId),
        query.threadId === undefined ? undefined : eq(comment.id, query.threadId),
        query.lang === undefined
          ? undefined
          : query.lang === WHOLE_STRING
            ? isNull(comment.lang)
            : eq(comment.lang, query.lang),
        query.state === undefined
          ? undefined
          : query.state === "open"
            ? isNull(comment.closedAt)
            : isNotNull(comment.closedAt),
        cursor && before
          ? or(
              lt(comment.createdAt, before),
              and(eq(comment.createdAt, before), lt(comment.id, cursor.id)),
            )
          : undefined,
      ),
    )
    .orderBy(desc(comment.createdAt), desc(comment.id))
    .limit(limit + 1);
  const page = firsts.slice(0, limit);
  const ids = page.map((first) => first.comment.id);
  const answers =
    ids.length === 0
      ? []
      : await db
          .select()
          .from(comment)
          .where(inJson(comment.threadId, ids))
          .orderBy(asc(comment.createdAt), asc(comment.id));
  const names = await namesOf(db, [...page.map((first) => first.comment), ...answers]);
  const view = (row: StoredComment): CommentView => ({
    id: row.id,
    by: speakerOf({ id: row.authorId, key: row.authorKey }, names),
    yours: readerId !== null && row.authorId === readerId,
    parts: shownParts(row.text, names, readerId),
    createdAt: row.createdAt,
    editedAt: row.editedAt,
  });
  const last = page.at(-1)?.comment;
  return {
    threads: page.map(({ comment: first, key, namespace }) => ({
      id: first.id,
      keyId: first.keyId,
      key,
      namespace,
      lang: first.lang,
      closedAt: first.closedAt,
      closedBy:
        first.closedAt === null
          ? null
          : speakerOf({ id: first.closedById, key: first.closedByKey }, names),
      comments: [first, ...answers.filter((row) => row.threadId === first.id)].map(view),
    })),
    next:
      firsts.length > limit && last !== undefined
        ? { at: last.createdAt.getTime(), id: last.id }
        : null,
  };
}

export async function findThread(
  db: Db,
  target: Project,
  threadId: string,
  readerId: string | null,
): Promise<Thread> {
  const { threads } = await listThreads(db, target, { threadId, limit: 1 }, readerId);
  const [found] = threads;
  if (found === undefined) throw new Refusal(404, "refusal.commentGone");
  return found;
}

export async function findComment(
  db: Db,
  target: Project,
  commentId: string,
): Promise<FoundComment> {
  const [row] = await db
    .select({ comment, key: stringKey.name, namespace: stringKey.namespace })
    .from(comment)
    .innerJoin(stringKey, eq(stringKey.id, comment.keyId))
    .where(and(eq(comment.id, commentId), eq(comment.projectId, target.id), inLivePlace(db)));
  if (row === undefined) throw new Refusal(404, "refusal.commentGone");
  return { ...row.comment, key: row.key, namespace: row.namespace };
}

export type CommentPlace = KeyName & {
  keyId: string;
  lang: string | null;
  threadId: string | null;
};

export async function placeOf(
  db: Db,
  target: Project,
  asked: { threadId: string } | { keyId: string; lang: string | null },
): Promise<CommentPlace> {
  if ("keyId" in asked) {
    const key = await findKey(db, target, asked.keyId);
    if (asked.lang !== null) requireTargetLanguage(target, asked.lang);
    return {
      keyId: key.id,
      key: key.name,
      namespace: key.namespace,
      lang: asked.lang,
      threadId: null,
    };
  }
  const answered = await findComment(db, target, asked.threadId);
  const threadId = answered.threadId ?? answered.id;
  const [answers] = await db
    .select({ total: count() })
    .from(comment)
    .where(eq(comment.threadId, threadId));
  if ((answers?.total ?? 0) >= MAX_ANSWERS) {
    throw new Refusal(409, "refusal.threadFull", { max: MAX_ANSWERS });
  }
  const { keyId, key, namespace, lang } = answered;
  return { keyId, key, namespace, lang, threadId };
}

const idOf = (by: Author) => (by.kind === "person" ? by.id : null);
const keyOf = (by: Author) => (by.kind === "key" ? by.name : null);
const OPENED = { closedAt: null, closedById: null, closedByKey: null };

export function commentInsert(
  db: Db,
  target: Project,
  place: CommentPlace,
  { id, stored, by, now }: { id: string; stored: string; by: Author; now: Date },
): Statement[] {
  const insert = db.insert(comment).values({
    id,
    projectId: target.id,
    keyId: place.keyId,
    lang: place.lang,
    threadId: place.threadId,
    text: stored,
    authorId: idOf(by),
    authorKey: keyOf(by),
    createdAt: now,
  });
  if (place.threadId === null) return [insert];
  return [insert, db.update(comment).set(OPENED).where(eq(comment.id, place.threadId))];
}

export const commentChange = (db: Db, commentId: string, stored: string, now: Date): Statement =>
  db.update(comment).set({ text: stored, editedAt: now }).where(eq(comment.id, commentId));

export const closeThread = (
  db: Db,
  threadId: string,
  closed: boolean,
  by: Author,
  now: Date,
): Statement =>
  db
    .update(comment)
    .set(closed ? { closedAt: now, closedById: idOf(by), closedByKey: keyOf(by) } : OPENED)
    .where(
      and(
        eq(comment.id, threadId),
        closed ? isNull(comment.closedAt) : isNotNull(comment.closedAt),
      ),
    );

export async function deleteComment(db: Db, { id, threadId }: StoredComment): Promise<void> {
  const answer = alias(comment, "answer");
  const unanswered = notExists(
    db.select({ one: sql`1` }).from(answer).where(eq(answer.threadId, comment.id)),
  );
  await runBatch(db, [
    db.delete(notification).where(eq(notification.commentId, id)),
    db.update(comment).set({ text: "" }).where(eq(comment.id, id)),
    db.delete(comment).where(and(eq(comment.id, id), unanswered)),
    ...(threadId === null
      ? []
      : [
          db.delete(comment).where(and(eq(comment.id, threadId), eq(comment.text, ""), unanswered)),
        ]),
  ]);
}

export async function listThreadWriters(db: Db, threadId: string): Promise<string[]> {
  const rows = await db
    .selectDistinct({ id: comment.authorId })
    .from(comment)
    .where(
      and(
        or(eq(comment.id, threadId), eq(comment.threadId, threadId)),
        isNotNull(comment.authorId),
        ne(comment.text, ""),
      ),
    );
  return rows.flatMap(({ id }) => (id === null ? [] : [id]));
}
