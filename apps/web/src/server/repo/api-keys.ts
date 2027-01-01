import { and, desc, eq, isNull, lt, sql } from "drizzle-orm";
import { KEY_SCOPES, type KeyScope } from "../authz";
import { runBatch } from "../db/batch";
import { apiKey, apiKeyUsage, user } from "../db/schema";
import type { Db } from "../platform";
import { Refusal } from "../refusal";
import { hashToken, randomToken, sameInConstantTime } from "../secret-token";
import type { Project } from "./projects";

export const KEY_MARK = "tsr_";
export const MAX_KEYS_PER_PROJECT = 20;
export const KEY_NAME_LENGTH = 60;
const SHOWN_LENGTH = KEY_MARK.length + 8;
const WINDOW_MS = 60_000;

export type ApiKey = {
  id: string;
  name: string;
  prefix: string;
  scopes: KeyScope[];
  createdBy: string | null;
  createdAt: number;
  lastUsedAt: number | null;
};

export type KeyOwner = { id: string; name: string; projectId: string; scopes: KeyScope[] };

export type Counted = { allowed: true } | { allowed: false; retryAfterSeconds: number };

const activeIn = (target: Project) =>
  and(eq(apiKey.projectId, target.id), isNull(apiKey.revokedAt));

export async function listApiKeys(db: Db, target: Project): Promise<ApiKey[]> {
  const rows = await db
    .select({
      id: apiKey.id,
      name: apiKey.name,
      prefix: apiKey.prefix,
      scopes: apiKey.scopes,
      createdBy: user.name,
      createdAt: apiKey.createdAt,
      lastUsedAt: apiKey.lastUsedAt,
    })
    .from(apiKey)
    .leftJoin(user, eq(user.id, apiKey.createdBy))
    .where(activeIn(target))
    .orderBy(desc(apiKey.createdAt), apiKey.id);
  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.getTime(),
    lastUsedAt: row.lastUsedAt?.getTime() ?? null,
  }));
}

export async function createApiKey(
  db: Db,
  target: Project,
  input: { name: string; scopes: readonly KeyScope[] },
  by: { id: string; name: string },
  now: Date,
): Promise<{ key: ApiKey; secret: string }> {
  const { name } = input;
  const scopes = KEY_SCOPES.filter((scope) => input.scopes.includes(scope));
  if (scopes.length === 0) throw new Refusal(400, "Choose at least one thing this key may do.");
  const existing = await listApiKeys(db, target);
  if (existing.length >= MAX_KEYS_PER_PROJECT) {
    throw new Refusal(
      409,
      `A project can have at most ${MAX_KEYS_PER_PROJECT} API keys. Revoke one you no longer use.`,
    );
  }
  if (existing.some((key) => key.name === name)) {
    throw new Refusal(409, `This project already has an API key named ${name}.`);
  }
  const secret = `${KEY_MARK}${randomToken()}`;
  const key = { id: crypto.randomUUID(), name, prefix: secret.slice(0, SHOWN_LENGTH), scopes };
  await db.insert(apiKey).values({
    ...key,
    projectId: target.id,
    hash: await hashToken(secret),
    createdAt: now,
    createdBy: by.id,
  });
  return {
    key: { ...key, createdBy: by.name, createdAt: now.getTime(), lastUsedAt: null },
    secret,
  };
}

export async function revokeApiKey(
  db: Db,
  target: Project,
  keyId: string,
  now: Date,
): Promise<void> {
  const revoked = await db
    .update(apiKey)
    .set({ revokedAt: now })
    .where(and(activeIn(target), eq(apiKey.id, keyId)))
    .returning({ id: apiKey.id });
  if (revoked.length === 0) {
    throw new Refusal(404, "This API key does not exist in this project, or is already revoked.");
  }
}

export async function findKeyOwner(db: Db, secret: string): Promise<KeyOwner | null> {
  if (!secret.startsWith(KEY_MARK)) return null;
  const hash = await hashToken(secret);
  const candidates = await db
    .select({
      id: apiKey.id,
      name: apiKey.name,
      projectId: apiKey.projectId,
      scopes: apiKey.scopes,
      hash: apiKey.hash,
    })
    .from(apiKey)
    .where(and(eq(apiKey.prefix, secret.slice(0, SHOWN_LENGTH)), isNull(apiKey.revokedAt)));
  const match = candidates.find((candidate) => sameInConstantTime(candidate.hash, hash));
  if (match === undefined) return null;
  const { hash: _hash, ...owner } = match;
  return owner;
}

export async function countRequest(
  db: Db,
  keyId: string,
  now: Date,
  limit: number,
): Promise<Counted> {
  const windowStart = Math.floor(now.getTime() / WINDOW_MS) * WINDOW_MS;
  const refused: Counted = {
    allowed: false,
    retryAfterSeconds: Math.max(1, Math.ceil((windowStart + WINDOW_MS - now.getTime()) / 1000)),
  };
  if (limit <= 0) return refused;
  const [counted] = await db
    .insert(apiKeyUsage)
    .values({ keyId, windowStart, count: 1 })
    .onConflictDoUpdate({
      target: [apiKeyUsage.keyId, apiKeyUsage.windowStart],
      set: { count: sql`${apiKeyUsage.count} + 1` },
      setWhere: sql`${apiKeyUsage.count} < ${limit}`,
    })
    .returning({ count: apiKeyUsage.count });
  if (counted === undefined) return refused;
  if (counted.count === 1) {
    await runBatch(db, [
      db.update(apiKey).set({ lastUsedAt: now }).where(eq(apiKey.id, keyId)),
      db
        .delete(apiKeyUsage)
        .where(and(eq(apiKeyUsage.keyId, keyId), lt(apiKeyUsage.windowStart, windowStart))),
    ]);
  }
  return { allowed: true };
}
