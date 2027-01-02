import { untranslated } from "~/i18n/text";
import type { Doer } from "./api-keys";
import {
  AuthzError,
  authorizeInProject,
  authorizeKey,
  EVERYTHING,
  type KeyScope,
  type Membership,
  type ProjectAction,
} from "./authz";
import type { Db } from "./platform";
import { Refusal } from "./refusal";
import { countRequest, findKeyOwner } from "./repo/api-keys";
import { countWithin } from "./repo/attempts";
import type { Author } from "./repo/comments";
import {
  ACCESS_MARK,
  COMMAND_MARK,
  findConnectionByToken,
  noteConnectionUse,
} from "./repo/connections";
import { findMembership } from "./repo/members";
import { findProjectById, listOpenProjects, type Project } from "./repo/projects";

export const API_REQUESTS_PER_MINUTE = 120;
const MINUTE_MS = 60_000;

export type KeyCaller = {
  kind: "key";
  id: string;
  name: string;
  scopes: readonly KeyScope[];
  project: Project;
};
export type PersonCaller = {
  kind: "person";
  id: string;
  name: string;
  scopes: readonly KeyScope[];
  userId: string;
  membership: Membership;
};
export type Caller = KeyCaller | PersonCaller;
export type Door = "api" | "agent";

export type Seat = {
  project: Project;
  scopes: readonly KeyScope[];
  by: Doer;
  author: Author;
};

export class RateLimited extends Error {
  readonly status = 429;
  readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number, whose: string) {
    super(`Too many requests with this ${whose}. Try again in ${retryAfterSeconds} seconds.`);
    this.name = "RateLimited";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

const BEARER = /^Bearer\s+(\S+)$/i;
const refused = (why: string) => new AuthzError(401, untranslated(why));

async function findPerson(db: Db, token: string, now: Date): Promise<PersonCaller> {
  const found = await findConnectionByToken(db, token, now);
  if (found === null) {
    throw refused("This connection has ended. Connect again, or run tessera login again.");
  }
  const membership = await findMembership(db, found.userId, found.workspaceId);
  if (membership === null) {
    throw refused("You are no longer in the workspace that this connection was made for.");
  }
  await noteConnectionUse(db, found, now);
  const { id, name, scopes, userId } = found;
  return { kind: "person", id, name, scopes, userId, membership };
}

async function findKey(db: Db, secret: string): Promise<KeyCaller> {
  const owner = await findKeyOwner(db, secret);
  const project = owner === null ? null : await findProjectById(db, owner.projectId);
  if (owner === null || project === null) {
    throw refused("This API key is not valid. It may have been revoked.");
  }
  const { id, name, scopes } = owner;
  return { kind: "key", id, name, scopes, project };
}

export async function identifyCaller(
  db: Db,
  headers: Headers,
  now: Date,
  door: Door = "api",
): Promise<Caller> {
  const token = BEARER.exec(headers.get("authorization") ?? "")?.[1];
  if (token === undefined) {
    throw refused(
      "Send the project's API key, or the token of a login, as Authorization: Bearer <key>.",
    );
  }
  if (token.startsWith(ACCESS_MARK) && door === "api") {
    throw refused("This token is for the MCP address of this server and opens nothing else.");
  }
  return token.startsWith(COMMAND_MARK) || token.startsWith(ACCESS_MARK)
    ? findPerson(db, token, now)
    : findKey(db, token);
}

export async function countCaller(
  db: Db,
  caller: Caller,
  now: Date,
  limit = API_REQUESTS_PER_MINUTE,
): Promise<void> {
  const counted =
    caller.kind === "key"
      ? await countRequest(db, caller.id, now, limit)
      : await countWithin(
          db,
          { key: `connection:${caller.id}`, most: limit, windowMs: MINUTE_MS },
          now,
        );
  if (!counted.allowed) {
    throw new RateLimited(
      counted.retryAfterSeconds,
      caller.kind === "key" ? "API key" : "connection",
    );
  }
}

export async function takeSeat(
  db: Db,
  caller: Caller,
  projectRef: string,
  action: ProjectAction,
  now: Date,
): Promise<Seat> {
  const named = (project: Project) => projectRef === project.slug || projectRef === project.id;
  if (caller.kind === "key") {
    const { project, scopes, name } = caller;
    if (!named(project)) {
      throw new Refusal(403, untranslated("This API key belongs to another project."));
    }
    authorizeKey(action, scopes);
    return {
      project,
      scopes,
      by: { actorId: null, access: EVERYTHING, now },
      author: { kind: "key", name },
    };
  }
  const { scopes, userId, membership } = caller;
  const open = (await listOpenProjects(db, membership)).find(({ project }) => named(project));
  if (open === undefined) throw new Refusal(404, "refusal.projectGone");
  authorizeKey(action, scopes);
  authorizeInProject(action, membership.role, open.access);
  return {
    project: open.project,
    scopes,
    by: { actorId: userId, access: open.access, now },
    author: { kind: "person", id: userId },
  };
}

export async function openSeat(
  db: Db,
  headers: Headers,
  projectRef: string,
  action: ProjectAction,
  now: Date,
  limit?: number,
): Promise<Seat> {
  const caller = await identifyCaller(db, headers, now);
  await countCaller(db, caller, now, limit);
  return takeSeat(db, caller, projectRef, action, now);
}
