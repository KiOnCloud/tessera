import type { ApiInbox, ApiInboxRead, ApiInboxReadRequest, ApiProjects } from "@tessera/core/api";
import { SOMEONE } from "@tessera/core/comments";
import { untranslated } from "~/i18n/text";
import type { Caller, PersonCaller } from "./api-auth";
import { AuthzError, EVERYTHING } from "./authz";
import { fields, InputError, idList, text } from "./input";
import type { Db } from "./platform";
import {
  listNotifications,
  readComments,
  readEverything,
  SHOWN_AT_ONCE,
} from "./repo/notifications";
import { listOpenProjects } from "./repo/projects";

export async function readProjects(db: Db, caller: Caller): Promise<ApiProjects> {
  const open =
    caller.kind === "key"
      ? [{ project: caller.project, access: EVERYTHING }]
      : await listOpenProjects(db, caller.membership);
  return {
    projects: open.map(({ project, access }) => ({
      name: project.name,
      slug: project.slug,
      sourceLang: project.sourceLang,
      languages: project.languages,
      permission: access.permission,
      mayTranslate:
        access.languages === null
          ? project.languages
          : project.languages.filter((lang) => access.languages?.includes(lang)),
    })),
  };
}

export function requirePerson(caller: Caller): PersonCaller {
  if (caller.kind === "person") return caller;
  throw new AuthzError(
    403,
    untranslated("An API key has no inbox. Run tessera login to read yours."),
  );
}

export async function readInbox(
  db: Db,
  { userId, membership }: PersonCaller,
  { unread }: { unread: boolean },
): Promise<ApiInbox> {
  const found = await listNotifications(db, userId, {
    workspaceId: membership.workspaceId,
    unread,
    limit: SHOWN_AT_ONCE + 1,
  });
  return {
    more: found.length > SHOWN_AT_ONCE,
    notifications: found
      .slice(0, SHOWN_AT_ONCE)
      .map(({ parts, by, commentId, slug, threadId, ...view }) => ({
        project: slug,
        thread: threadId,
        comment: commentId,
        kind: view.kind,
        key: view.key,
        namespace: view.namespace,
        lang: view.lang,
        author: by.kind === "key" ? { kind: "key", name: by.name } : { kind: "person" },
        text: parts
          .map((part) => (part.kind === "text" ? part.text : part.you ? "@you" : `@${SOMEONE}`))
          .join(""),
        createdAt: view.createdAt.toISOString(),
        read: view.read,
      })),
  };
}

function momentOf(value: unknown): Date {
  const at = new Date(text(value, "field.time", 40));
  if (Number.isNaN(at.getTime())) {
    throw new InputError(untranslated("Give upTo as a time, such as 2026-03-01T09:00:00.000Z."));
  }
  return at;
}

export async function markInboxRead(
  db: Db,
  { userId, membership }: PersonCaller,
  body: unknown,
  now: Date,
): Promise<ApiInboxRead> {
  const given: Partial<Record<keyof ApiInboxReadRequest, unknown>> = fields(body);
  const { workspaceId } = membership;
  if (given.comments !== undefined) {
    const comments = idList(given.comments, "field.comments", SHOWN_AT_ONCE);
    await readComments(db, userId, workspaceId, comments, now);
  }
  if (given.comments === undefined || given.upTo !== undefined) {
    await readEverything(db, userId, momentOf(given.upTo), now, workspaceId);
  }
  return { read: true };
}
