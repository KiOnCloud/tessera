import type { NotificationKind } from "@tessera/core/comments";
import {
  and,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lte,
  notInArray,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { isLocale, type Locale } from "~/i18n/text";
import { mayTranslate } from "../authz";
import type { Statement } from "../db/batch";
import { chunkRows } from "../db/chunk";
import {
  comment,
  notification,
  notificationMute,
  notificationSetting,
  project,
  stringKey,
  translation,
  user,
} from "../db/schema";
import type { Db } from "../platform";
import {
  inLivePlace,
  namesOf,
  type ShownPart,
  type Speaker,
  shownParts,
  speakerOf,
} from "./comments";
import { mayOpen, wantsToHear } from "./project-people";
import type { OpenProject } from "./projects";
import { inJson } from "./string-filter";

const DAY_MS = 24 * 60 * 60_000;
export const NOTIFICATION_DAYS = 90;
const EMAIL_GIVEN_UP_MS = DAY_MS;
export const SHOWN_AT_ONCE = 30;
const NOTIFICATION_COLUMNS = 6;

export type EmailSettings = { mentions: boolean; answers: boolean };
const EVERY_EMAIL: EmailSettings = { mentions: true, answers: true };

export async function readEmailSettings(db: Db, userId: string): Promise<EmailSettings> {
  const [row] = await db
    .select({
      mentions: notificationSetting.emailMentions,
      answers: notificationSetting.emailAnswers,
    })
    .from(notificationSetting)
    .where(eq(notificationSetting.userId, userId));
  return row ?? EVERY_EMAIL;
}

export async function saveEmailSettings(
  db: Db,
  userId: string,
  { mentions, answers }: EmailSettings,
): Promise<void> {
  const set = { emailMentions: mentions, emailAnswers: answers };
  await db
    .insert(notificationSetting)
    .values({ userId, ...set })
    .onConflictDoUpdate({ target: notificationSetting.userId, set });
}

export async function listMuted(db: Db, userId: string): Promise<string[]> {
  const rows = await db
    .select({ id: notificationMute.projectId })
    .from(notificationMute)
    .where(eq(notificationMute.userId, userId));
  return rows.map(({ id }) => id);
}

export async function muteProject(
  db: Db,
  userId: string,
  projectId: string,
  muted: boolean,
): Promise<void> {
  if (muted) {
    await db.insert(notificationMute).values({ userId, projectId }).onConflictDoNothing();
    return;
  }
  await db
    .delete(notificationMute)
    .where(and(eq(notificationMute.userId, userId), eq(notificationMute.projectId, projectId)));
}

export async function listMutedBy(db: Db, projectId: string): Promise<Set<string>> {
  const rows = await db
    .select({ id: notificationMute.userId })
    .from(notificationMute)
    .where(eq(notificationMute.projectId, projectId));
  return new Set(rows.map(({ id }) => id));
}

export async function listWantingEmail(
  db: Db,
  userIds: readonly string[],
  kind: NotificationKind,
): Promise<Set<string>> {
  if (kind === "comment") return new Set();
  const wanted =
    kind === "mention" ? notificationSetting.emailMentions : notificationSetting.emailAnswers;
  const rows = await db
    .select({ id: user.id })
    .from(user)
    .leftJoin(notificationSetting, eq(notificationSetting.userId, user.id))
    .where(
      and(
        inJson(user.id, userIds),
        eq(user.emailVerified, true),
        or(isNull(wanted), eq(wanted, true)),
      ),
    );
  return new Set(rows.map(({ id }) => id));
}

export type Told = { userId: string; kind: NotificationKind; emailAt: Date | null };

export const notificationInserts = (
  db: Db,
  commentId: string,
  told: readonly Told[],
  now: Date,
): Statement[] =>
  chunkRows(
    told.map((entry) => ({ ...entry, commentId, createdAt: now })),
    NOTIFICATION_COLUMNS,
  ).map((rows) =>
    db
      .insert(notification)
      .values(rows)
      .onConflictDoUpdate({
        target: [notification.userId, notification.commentId],
        set: {
          kind: sql`excluded.kind`,
          createdAt: sql`excluded.created_at`,
          emailAt: sql`excluded.email_at`,
          readAt: null,
        },
      }),
  );

export const forgetMentions = (
  db: Db,
  commentId: string,
  stillNamed: readonly string[],
): Statement =>
  db
    .delete(notification)
    .where(
      and(
        eq(notification.commentId, commentId),
        eq(notification.kind, "mention"),
        stillNamed.length === 0 ? undefined : notInArray(notification.userId, [...stillNamed]),
      ),
    );

const inThread = (threadId: string): SQL =>
  sql`${notification.commentId} in (select ${comment.id} from ${comment} where ${or(
    eq(comment.id, threadId),
    eq(comment.threadId, threadId),
  )})`;

export const readThreadUpdate = (db: Db, userId: string, threadId: string, now: Date): Statement =>
  db
    .update(notification)
    .set({ readAt: now })
    .where(and(eq(notification.userId, userId), isNull(notification.readAt), inThread(threadId)));

const saidInWorkspace = (db: Db, workspaceId: string) =>
  inArray(
    notification.commentId,
    db
      .select({ id: comment.id })
      .from(comment)
      .innerJoin(project, eq(project.id, comment.projectId))
      .where(eq(project.workspaceId, workspaceId)),
  );

export async function readEverything(
  db: Db,
  userId: string,
  upTo: Date,
  now: Date,
  workspaceId?: string,
): Promise<void> {
  await db
    .update(notification)
    .set({ readAt: now })
    .where(
      and(
        eq(notification.userId, userId),
        isNull(notification.readAt),
        lte(notification.createdAt, upTo),
        workspaceId === undefined ? undefined : saidInWorkspace(db, workspaceId),
      ),
    );
}

export async function readComments(
  db: Db,
  userId: string,
  workspaceId: string,
  commentIds: readonly string[],
  now: Date,
): Promise<void> {
  await db
    .update(notification)
    .set({ readAt: now })
    .where(
      and(
        eq(notification.userId, userId),
        isNull(notification.readAt),
        inJson(notification.commentId, commentIds),
        saidInWorkspace(db, workspaceId),
      ),
    );
}

export async function readThread(
  db: Db,
  userId: string,
  threadId: string,
  now: Date,
): Promise<void> {
  await readThreadUpdate(db, userId, threadId, now);
}

const heardBy = (db: Db, userId: string) =>
  and(
    eq(notification.userId, userId),
    inLivePlace(db),
    mayOpen(db, userId),
    wantsToHear(db, userId),
  );

export async function countUnread(db: Db, userId: string): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(notification)
    .innerJoin(comment, eq(comment.id, notification.commentId))
    .innerJoin(stringKey, eq(stringKey.id, comment.keyId))
    .innerJoin(project, eq(project.id, comment.projectId))
    .where(and(heardBy(db, userId), isNull(notification.readAt)));
  return row?.total ?? 0;
}

export type NotificationView = {
  commentId: string;
  kind: NotificationKind;
  by: Speaker;
  parts: ShownPart[];
  project: string;
  slug: string;
  threadId: string;
  key: string;
  namespace: string;
  lang: string | null;
  createdAt: Date;
  read: boolean;
};

async function readNotifications(
  db: Db,
  userId: string,
  where: SQL | undefined,
  limit: number,
): Promise<NotificationView[]> {
  const rows = await db
    .select({
      comment,
      kind: notification.kind,
      createdAt: notification.createdAt,
      readAt: notification.readAt,
      project: project.name,
      slug: project.slug,
      key: stringKey.name,
      namespace: stringKey.namespace,
    })
    .from(notification)
    .innerJoin(comment, eq(comment.id, notification.commentId))
    .innerJoin(stringKey, eq(stringKey.id, comment.keyId))
    .innerJoin(project, eq(project.id, comment.projectId))
    .where(and(heardBy(db, userId), where))
    .orderBy(desc(notification.createdAt), desc(notification.commentId))
    .limit(limit);
  const names = await namesOf(
    db,
    rows.map((row) => row.comment),
  );
  return rows.map(({ comment: about, readAt, ...row }) => ({
    ...row,
    commentId: about.id,
    threadId: about.threadId ?? about.id,
    lang: about.lang,
    by: speakerOf({ id: about.authorId, key: about.authorKey }, names),
    parts: shownParts(about.text, names, userId),
    read: readAt !== null,
  }));
}

export const listNotifications = (
  db: Db,
  userId: string,
  {
    workspaceId,
    unread = false,
    limit = SHOWN_AT_ONCE,
  }: { workspaceId?: string; unread?: boolean; limit?: number } = {},
): Promise<NotificationView[]> =>
  readNotifications(
    db,
    userId,
    and(
      workspaceId === undefined ? undefined : eq(project.workspaceId, workspaceId),
      unread ? isNull(notification.readAt) : undefined,
    ),
    limit,
  );

export type CommentAddress = {
  workspaceId: string;
  slug: string;
  keyId: string;
  lang: string | null;
  threadId: string;
};

export async function findCommentAddress(
  db: Db,
  userId: string,
  commentId: string,
): Promise<CommentAddress | null> {
  const [row] = await db
    .select({
      workspaceId: project.workspaceId,
      slug: project.slug,
      keyId: comment.keyId,
      lang: comment.lang,
      threadId: sql<string>`coalesce(${comment.threadId}, ${comment.id})`,
    })
    .from(comment)
    .innerJoin(stringKey, eq(stringKey.id, comment.keyId))
    .innerJoin(project, eq(project.id, comment.projectId))
    .where(and(eq(comment.id, commentId), inLivePlace(db), mayOpen(db, userId)));
  return row ?? null;
}

export type WaitingTexts = {
  slug: string;
  project: string;
  missing: number;
  review: number;
};

export async function countWaitingTexts(
  db: Db,
  open: readonly OpenProject[],
): Promise<WaitingTexts[]> {
  const ids = open.map(({ project: { id } }) => id);
  const live = and(inJson(stringKey.projectId, ids), isNull(stringKey.deletedAt));
  const [totals, counts] = await Promise.all([
    db
      .select({ projectId: stringKey.projectId, total: count() })
      .from(stringKey)
      .where(live)
      .groupBy(stringKey.projectId),
    db
      .select({
        projectId: stringKey.projectId,
        lang: translation.lang,
        total: count(),
        review: sql<number>`sum(${translation.status} = 'review')`.mapWith(Number),
      })
      .from(translation)
      .innerJoin(stringKey, eq(stringKey.id, translation.keyId))
      .where(live)
      .groupBy(stringKey.projectId, translation.lang),
  ]);
  return open.flatMap(({ project: { id, slug, name, languages }, access }) => {
    const keys = totals.find(({ projectId }) => projectId === id)?.total ?? 0;
    const inLanguage = (lang: string) =>
      counts.find((row) => row.projectId === id && row.lang === lang);
    const sum = (wanted: readonly string[], of: (lang: string) => number) =>
      wanted.reduce((total, lang) => total + of(lang), 0);
    const missing = sum(
      languages.filter((lang) => mayTranslate(access, lang)),
      (lang) => keys - (inLanguage(lang)?.total ?? 0),
    );
    const review = sum(
      languages.filter((lang) => mayTranslate(access, lang, "review")),
      (lang) => inLanguage(lang)?.review ?? 0,
    );
    return missing + review === 0 ? [] : [{ slug, project: name, missing, review }];
  });
}

export async function listPeopleToEmail(
  db: Db,
  commentId: string,
  now: Date,
): Promise<{ id: string; email: string; locale: Locale }[]> {
  const rows = await db
    .select({ id: user.id, email: user.email, locale: user.locale })
    .from(notification)
    .innerJoin(user, eq(user.id, notification.userId))
    .where(and(eq(notification.commentId, commentId), lte(notification.emailAt, now)));
  return rows.map(({ locale, ...row }) => ({ ...row, locale: isLocale(locale) ? locale : "en" }));
}

export async function claimEmail(
  db: Db,
  userId: string,
  now: Date,
): Promise<{ ids: string[]; notifications: NotificationView[] }> {
  const claimed = await db
    .update(notification)
    .set({ emailAt: null })
    .where(and(eq(notification.userId, userId), isNotNull(notification.emailAt)))
    .returning({ id: notification.commentId });
  const ids = claimed.map(({ id }) => id);
  if (ids.length === 0) return { ids, notifications: [] };
  const wanted = await readEmailSettings(db, userId);
  const kinds: NotificationKind[] = [
    ...(wanted.mentions ? (["mention"] as const) : []),
    ...(wanted.answers ? (["answer"] as const) : []),
  ];
  if (kinds.length === 0) return { ids, notifications: [] };
  const news = await readNotifications(
    db,
    userId,
    and(
      inJson(notification.commentId, ids),
      isNull(notification.readAt),
      inArray(notification.kind, kinds),
      gt(notification.createdAt, new Date(now.getTime() - EMAIL_GIVEN_UP_MS)),
    ),
    SHOWN_AT_ONCE,
  );
  return { ids, notifications: news.reverse() };
}

export async function giveBackEmail(
  db: Db,
  userId: string,
  commentIds: readonly string[],
  now: Date,
): Promise<void> {
  await db
    .update(notification)
    .set({ emailAt: now })
    .where(and(eq(notification.userId, userId), inJson(notification.commentId, commentIds)));
}

export async function forgetNotifications(db: Db, now: Date): Promise<void> {
  const before = new Date(now.getTime() - NOTIFICATION_DAYS * DAY_MS);
  await db.delete(notification).where(lte(notification.createdAt, before));
}
