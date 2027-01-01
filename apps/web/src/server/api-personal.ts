import type { ApiInbox, ApiInboxRead, ApiProjects } from "@tessera/core/api";
import { SOMEONE } from "@tessera/core/comments";
import { untranslated } from "~/i18n/text";
import type { Caller, PersonCaller } from "./api-auth";
import { AuthzError, EVERYTHING } from "./authz";
import { fields, InputError, text } from "./input";
import type { Db } from "./platform";
import { listNotifications, readEverything } from "./repo/notifications";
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

export async function readInbox(db: Db, { userId, membership }: PersonCaller): Promise<ApiInbox> {
  const notifications = await listNotifications(db, userId, membership.workspaceId);
  return {
    notifications: notifications.map(({ parts, by, commentId, slug, threadId, ...view }) => ({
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
  const upTo = momentOf(fields(body).upTo);
  await readEverything(db, userId, upTo, now, membership.workspaceId);
  return { readUpTo: upTo.toISOString() };
}
