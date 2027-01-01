import { untranslated } from "~/i18n/text";
import { AuthzError, type KeyScope } from "./authz";
import type { Db } from "./platform";
import { Refusal } from "./refusal";
import { countRequest, findKeyOwner } from "./repo/api-keys";
import { findProjectById, type Project } from "./repo/projects";

export const API_REQUESTS_PER_MINUTE = 120;

export type KeyAccess = {
  project: Project;
  apiKey: { id: string; name: string };
  scopes: readonly KeyScope[];
};

export class RateLimited extends Error {
  readonly status = 429;
  readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number) {
    super(`Too many requests with this API key. Try again in ${retryAfterSeconds} seconds.`);
    this.name = "RateLimited";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

const BEARER = /^Bearer\s+(\S+)$/i;

export async function authenticateApiKey(
  db: Db,
  headers: Headers,
  projectRef: string,
  now: Date,
  limit = API_REQUESTS_PER_MINUTE,
): Promise<KeyAccess> {
  const secret = BEARER.exec(headers.get("authorization") ?? "")?.[1];
  if (secret === undefined) {
    throw new AuthzError(
      401,
      untranslated("Send the project's API key as Authorization: Bearer <key>."),
    );
  }
  const owner = await findKeyOwner(db, secret);
  const project = owner === null ? null : await findProjectById(db, owner.projectId);
  if (owner === null || project === null) {
    throw new AuthzError(401, untranslated("This API key is not valid. It may have been revoked."));
  }
  const counted = await countRequest(db, owner.id, now, limit);
  if (!counted.allowed) throw new RateLimited(counted.retryAfterSeconds);
  if (projectRef !== project.slug && projectRef !== project.id) {
    throw new Refusal(403, untranslated("This API key belongs to another project."));
  }
  return { project, apiKey: { id: owner.id, name: owner.name }, scopes: owner.scopes };
}
