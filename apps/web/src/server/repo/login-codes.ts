import { and, desc, eq, gt, isNotNull, isNull, lt, lte, sql } from "drizzle-orm";
import { runBatch } from "../db/batch";
import { account, loginCode, session, user } from "../db/schema";
import type { Db } from "../platform";

export const CODE_LIFETIME_MS = 10 * 60_000;
export const CODE_TRIES = 5;
export const CODE_INTERVAL_MS = 30_000;
const DAY_MS = 24 * 60 * 60_000;
const CODES_PER_ASKER = 10;
const CODES_PER_ADDRESS = 30;
const CODES_PER_NETWORK = 20;

export type NewLoginCode = {
  requestHash: string;
  email: string;
  codeHash: string;
  name: string | null;
  network: string | null;
};

export type StoredCode = "stored" | "too-soon" | "too-many";

export async function storeLoginCode(db: Db, code: NewLoginCode, now: Date): Promise<StoredCode> {
  const at = now.getTime();
  const sameAsker = sql`email = ${code.email} and network is ${code.network}`;
  const today = sql`created_at > ${at - DAY_MS}`;
  const stored = await db
    .insert(loginCode)
    .select(
      sql`select ${code.requestHash}, ${code.email}, ${code.codeHash}, ${code.name},
        ${code.network}, 0, ${at}, null, ${at + CODE_LIFETIME_MS}, null
      where not exists (
          select 1 from login_code where ${sameAsker} and created_at > ${at - CODE_INTERVAL_MS})
        and (select count(*) from login_code where ${sameAsker} and ${today}) < ${CODES_PER_ASKER}
        and (select count(*) from login_code where email = ${code.email} and ${today})
          < ${CODES_PER_ADDRESS}
        and (${code.network} is null or (select count(*) from login_code
          where network = ${code.network} and ${today}) < ${CODES_PER_NETWORK})`,
    )
    .returning({ requestHash: loginCode.requestHash });
  if (stored.length > 0) return "stored";
  const [last] = await db
    .select({ createdAt: loginCode.createdAt })
    .from(loginCode)
    .where(and(eq(loginCode.email, code.email), sql`${loginCode.network} is ${code.network}`))
    .orderBy(desc(loginCode.createdAt))
    .limit(1);
  const waits = last !== undefined && last.createdAt.getTime() + CODE_INTERVAL_MS > at;
  return waits ? "too-soon" : "too-many";
}

export async function markCodeSent(db: Db, requestHash: string, now: Date | null): Promise<void> {
  await db
    .update(loginCode)
    .set({ sentAt: now })
    .where(and(eq(loginCode.requestHash, requestHash), isNull(loginCode.usedAt)));
}

export type ProvenAddress = { email: string; name: string | null };

const usable = (requestHash: string, now: Date) =>
  and(
    eq(loginCode.requestHash, requestHash),
    isNull(loginCode.usedAt),
    gt(loginCode.expiresAt, now),
  );

export async function tryLoginCode(
  db: Db,
  requestHash: string,
  codeHash: string,
  now: Date,
): Promise<ProvenAddress | "wrong" | "over"> {
  const [tried] = await db
    .update(loginCode)
    .set({ attempts: sql`${loginCode.attempts} + 1` })
    .where(and(usable(requestHash, now), lt(loginCode.attempts, CODE_TRIES)))
    .returning({
      email: loginCode.email,
      name: loginCode.name,
      codeHash: loginCode.codeHash,
      sentAt: loginCode.sentAt,
      attempts: loginCode.attempts,
    });
  if (tried === undefined) return "over";
  if (tried.sentAt === null || tried.codeHash !== codeHash) {
    return tried.attempts < CODE_TRIES ? "wrong" : "over";
  }
  await db
    .update(loginCode)
    .set({ attempts: sql`${loginCode.attempts} - 1` })
    .where(eq(loginCode.requestHash, requestHash));
  return { email: tried.email, name: tried.name };
}

export async function spendLoginCode(db: Db, requestHash: string, now: Date): Promise<boolean> {
  const spent = await db
    .update(loginCode)
    .set({ usedAt: now })
    .where(and(usable(requestHash, now), isNotNull(loginCode.sentAt)))
    .returning({ requestHash: loginCode.requestHash });
  return spent.length > 0;
}

export async function takeOverAccount(db: Db, userId: string, now: Date): Promise<void> {
  await runBatch(db, [
    db.delete(account).where(eq(account.userId, userId)),
    db.delete(session).where(eq(session.userId, userId)),
    db.update(user).set({ emailVerified: true, updatedAt: now }).where(eq(user.id, userId)),
  ]);
}

export async function confirmAddress(db: Db, userId: string, now: Date): Promise<void> {
  await db.update(user).set({ emailVerified: true, updatedAt: now }).where(eq(user.id, userId));
}

export async function forgetLoginCodes(db: Db, now: Date): Promise<void> {
  await db.delete(loginCode).where(lte(loginCode.createdAt, new Date(now.getTime() - DAY_MS)));
}
