import type { ApiCommentRequest, ApiComments, ApiThread, ApiThreadSaid } from "@tessera/core/api";
import { COMMENT_MAX_LENGTH, WHOLE_STRING } from "@tessera/core/comments";
import { untranslated } from "~/i18n/text";
import { fields, flag, InputError, language, namespaceOf, oneOf, text } from "./input";
import type { Db } from "./platform";
import { listThreads, type Thread, type ThreadPlace } from "./repo/comments";
import type { Project } from "./repo/projects";
import { findKeyByName } from "./repo/strings";
import { say, setClosed, type Talk } from "./talk";

const SOMEONE = "someone";

const asApi = (thread: Thread): ApiThread => ({
  id: thread.id,
  key: thread.key,
  namespace: thread.namespace,
  lang: thread.lang,
  open: thread.closedAt === null,
  comments: thread.comments.map(({ id, by, parts, createdAt, editedAt }) => ({
    id,
    author: by.kind === "key" ? { kind: "key", name: by.name } : { kind: "person" },
    text: parts.map((part) => (part.kind === "text" ? part.text : `@${SOMEONE}`)).join(""),
    createdAt: createdAt.toISOString(),
    editedAt: editedAt?.toISOString() ?? null,
  })),
});

const CURSOR = /^(\d{1,15})\.([\w-]{1,60})$/;

function placeOf(cursor: string | null): ThreadPlace | null {
  if (cursor === null) return null;
  const [, at, id] = CURSOR.exec(cursor) ?? [];
  if (at === undefined || id === undefined) {
    throw new InputError(
      untranslated("The cursor cannot be read. Pass nextCursor of the previous answer."),
    );
  }
  return { at: Number(at), id };
}

export async function readThreads(
  db: Db,
  target: Project,
  query: URLSearchParams,
): Promise<ApiComments> {
  const lang = query.get("lang");
  const state = oneOf(query.get("state") ?? "open", ["open", "closed", "all"], "field.status");
  const { threads, next } = await listThreads(
    db,
    target,
    {
      cursor: placeOf(query.get("cursor")),
      ...(state === "all" ? {} : { state }),
      ...(lang === null
        ? {}
        : { lang: lang === WHOLE_STRING ? WHOLE_STRING : language(lang, "field.language") }),
    },
    null,
  );
  return {
    threads: threads.map(asApi),
    nextCursor: next === null ? null : `${next.at}.${next.id}`,
  };
}

export async function saidByKey(talk: Talk, body: unknown): Promise<ApiThreadSaid> {
  const given = fields(body) as Partial<Record<keyof ApiCommentRequest, unknown>>;
  const words = text(given.text, "field.comment", COMMENT_MAX_LENGTH);
  const at =
    given.thread === undefined
      ? {
          keyId: await findKeyByName(talk.db, talk.project, {
            name: text(given.key, "field.key", 500),
            namespace: namespaceOf(given.namespace),
          }),
          lang: given.lang == null ? null : language(given.lang, "field.language"),
        }
      : { threadId: text(given.thread, "field.comment", 60) };
  const { commentId, thread } = await say(talk, { text: words, meant: [], at });
  return { commentId, thread: asApi(thread) };
}

export async function openedByKey(talk: Talk, threadId: string, body: unknown): Promise<ApiThread> {
  const closed = !flag(fields(body).open, "field.status");
  return asApi(await setClosed(talk, { threadId, closed }, null));
}
