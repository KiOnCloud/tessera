import {
  COMMENT_MAX_LENGTH,
  type CommentPart,
  cleanComment,
  commentParts,
  MAX_MENTIONS,
  type NotificationKind,
  namePeople,
  SOMEONE,
  spokenComment,
} from "@tessera/core/comments";
import { type Access, allows, mayTranslate } from "./authz";
import { runBatch, type Statement } from "./db/batch";
import { InputError } from "./input";
import type { Db } from "./platform";
import { Refusal } from "./refusal";
import { countAttempts } from "./repo/attempts";
import {
  type Author,
  closeThread,
  commentChange,
  commentInsert,
  deleteComment,
  findComment,
  findThread,
  listThreadWriters,
  placeOf,
  type StoredComment,
  type Thread,
} from "./repo/comments";
import { jobInsert } from "./repo/jobs";
import {
  forgetMentions,
  listMutedBy,
  listWantingEmail,
  notificationInserts,
  readThreadUpdate,
  type Told,
} from "./repo/notifications";
import { listWorkspacePeople, type ProjectPerson } from "./repo/project-people";
import type { Project } from "./repo/projects";
import { readLastWriter } from "./repo/strings";
import { announce } from "./repo/webhook-events";

export const EMAIL_DELAY_MS = 60_000;
const COMMENTS_AN_HOUR = 120;
const HOUR_MS = 60 * 60_000;

export type Talk = {
  db: Db;
  project: Project;
  by: Author;
  emailOrigin: string | null;
  now: Date;
};

export type Said = { commentId: string; thread: Thread; outside: string[]; unclear: string[] };

const readerOf = ({ by }: Talk) => (by.kind === "person" ? by.id : null);

const namedIn = (stored: string) =>
  commentParts(stored).flatMap((part: CommentPart) => (part.kind === "person" ? [part.id] : []));

function readText(talk: Talk, people: readonly ProjectPerson[], text: string, meant: string[]) {
  const clean = cleanComment(text);
  if (clean === "") throw new InputError("input.required", { field: { key: "field.comment" } });
  if (clean.length > COMMENT_MAX_LENGTH) {
    throw new InputError("input.tooLong", {
      field: { key: "field.comment" },
      max: COMMENT_MAX_LENGTH,
    });
  }
  const known =
    talk.by.kind === "key"
      ? []
      : people.map(({ id, name, access }) => ({ id, name, inside: access !== null }));
  const named = namePeople(clean, known, meant);
  if (named.people.length > MAX_MENTIONS) {
    throw new Refusal(400, "refusal.tooManyMentions", { max: MAX_MENTIONS });
  }
  return named;
}

async function countComment({ db, by, now }: Talk): Promise<void> {
  const who = by.kind === "person" ? by.id : by.name;
  const limit = { key: `comment:${by.kind}:${who}`, most: COMMENTS_AN_HOUR, windowMs: HOUR_MS };
  if (!(await countAttempts(db, [limit], now))) throw new Refusal(429, "refusal.tooManyComments");
}

async function tell(
  { db, project, by, emailOrigin, now }: Talk,
  commentId: string,
  people: readonly ProjectPerson[],
  groups: readonly { kind: NotificationKind; ids: readonly string[] }[],
): Promise<Statement[]> {
  const muted = await listMutedBy(db, project.id);
  const inside = new Set(people.flatMap(({ id, access }) => (access === null ? [] : [id])));
  const told = new Map<string, Told>();
  for (const { kind, ids } of groups) {
    const fresh = ids.filter(
      (id) =>
        inside.has(id) &&
        !muted.has(id) &&
        !told.has(id) &&
        !(by.kind === "person" && by.id === id),
    );
    const byEmail =
      emailOrigin === null ? new Set<string>() : await listWantingEmail(db, fresh, kind);
    for (const userId of fresh) {
      const emailAt = byEmail.has(userId) ? new Date(now.getTime() + EMAIL_DELAY_MS) : null;
      told.set(userId, { userId, kind, emailAt });
    }
  }
  const all = [...told.values()];
  const dueAt = all.find(({ emailAt }) => emailAt !== null)?.emailAt ?? null;
  return [
    ...notificationInserts(db, commentId, all, now),
    ...(dueAt === null || emailOrigin === null
      ? []
      : [
          jobInsert(db, {
            kind: "comment.email",
            payload: { commentId, origin: emailOrigin },
            runAt: dueAt,
          }),
        ]),
  ];
}

export async function say(
  talk: Talk,
  input: {
    text: string;
    meant: string[];
    at: { threadId: string } | { keyId: string; lang: string | null };
  },
): Promise<Said> {
  const { db, project, by, now } = talk;
  const people = await listWorkspacePeople(db, project);
  const named = readText(talk, people, input.text, input.meant);
  const place = await placeOf(db, project, input.at);
  await countComment(talk);

  const id = crypto.randomUUID();
  const mentions = { kind: "mention", ids: named.people } as const;
  const others =
    place.threadId === null
      ? ({
          kind: "comment",
          ids: [
            ...people.flatMap(({ id: who, access }) =>
              access !== null && allows(access, "edit") ? [who] : [],
            ),
            ...(await readLastWriter(db, place)),
          ],
        } as const)
      : ({ kind: "answer", ids: await listThreadWriters(db, place.threadId) } as const);
  await runBatch(db, [
    ...commentInsert(db, project, place, { id, stored: named.stored, by, now }),
    ...(place.threadId !== null && by.kind === "person"
      ? [readThreadUpdate(db, by.id, place.threadId, now)]
      : []),
    ...(await tell(talk, id, people, [mentions, others])),
    ...announce(db, project, {
      event: {
        type: "comment.created",
        data: {
          ...threadOf(place),
          thread: place.threadId ?? id,
          comment: id,
          text: spokenComment(named.stored, () => SOMEONE),
        },
      },
      actorId: readerOf(talk),
      now,
    }),
  ]);
  return {
    commentId: id,
    thread: await findThread(db, project, place.threadId ?? id, readerOf(talk)),
    outside: named.outside,
    unclear: named.unclear,
  };
}

const threadOf = ({
  key,
  namespace,
  lang,
}: {
  key: string;
  namespace: string;
  lang: string | null;
}) => ({
  key,
  namespace,
  lang,
});

const wrote = ({ by }: Talk, stored: StoredComment) =>
  by.kind === "person" && stored.authorId === by.id;

export async function changeComment(
  talk: Talk,
  input: { commentId: string; text: string; meant: string[] },
): Promise<Said> {
  const { db, project, now } = talk;
  const stored = await findComment(db, project, input.commentId);
  if (!wrote(talk, stored)) throw new Refusal(403, "refusal.notYourComment");
  if (stored.text === "") throw new Refusal(404, "refusal.commentGone");
  const people = await listWorkspacePeople(db, project);
  const named = readText(talk, people, input.text, input.meant);
  if (named.stored !== stored.text) {
    const before = namedIn(stored.text);
    const fresh = named.people.filter((id) => !before.includes(id));
    await runBatch(db, [
      commentChange(db, stored.id, named.stored, now),
      forgetMentions(db, stored.id, named.people),
      ...(await tell(talk, stored.id, people, [{ kind: "mention", ids: fresh }])),
    ]);
  }
  return {
    commentId: stored.id,
    thread: await findThread(db, project, stored.threadId ?? stored.id, readerOf(talk)),
    outside: named.outside,
    unclear: named.unclear,
  };
}

export async function removeComment(talk: Talk, commentId: string, access: Access): Promise<void> {
  const stored = await findComment(talk.db, talk.project, commentId);
  if (!wrote(talk, stored) && !allows(access, "manage")) {
    throw new Refusal(403, "refusal.notYourComment");
  }
  await deleteComment(talk.db, stored);
}

const mayClose = (access: Access, lang: string | null) =>
  lang === null ? allows(access, "edit") : mayTranslate(access, lang);

export async function setClosed(
  talk: Talk,
  input: { threadId: string; closed: boolean },
  access: Access | null,
): Promise<Thread> {
  const { db, project, by, now } = talk;
  const first = await findComment(db, project, input.threadId);
  if (first.threadId !== null) throw new Refusal(400, "refusal.closeTheThread");
  const allowed = access === null || mayClose(access, first.lang);
  if (!allowed && !wrote(talk, first)) throw new Refusal(403, "refusal.mayNotClose");
  if (input.closed !== (first.closedAt !== null)) {
    await runBatch(db, [
      closeThread(db, first.id, input.closed, by, now),
      ...announce(db, project, {
        event: {
          type: input.closed ? "thread.closed" : "thread.reopened",
          data: { ...threadOf(first), thread: first.id },
        },
        actorId: readerOf(talk),
        now,
      }),
    ]);
  }
  return findThread(db, project, first.id, readerOf(talk));
}
