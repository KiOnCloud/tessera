import { and, eq, gt, sql } from "drizzle-orm";
import { isLocale, type Locale } from "~/i18n/text";
import { runBatch } from "../db/batch";
import { account, invitation, user } from "../db/schema";
import type { Db } from "../platform";

export const PASSWORD = "credential";

export type Person = {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  locale: Locale | null;
};

const columns = {
  id: user.id,
  name: user.name,
  email: user.email,
  emailVerified: user.emailVerified,
  locale: user.locale,
};

const asPerson = (row: Omit<Person, "locale"> & { locale: string | null }): Person => ({
  ...row,
  locale: isLocale(row.locale) ? row.locale : null,
});

export async function findPersonByEmail(db: Db, email: string): Promise<Person | null> {
  const [row] = await db.select(columns).from(user).where(eq(user.email, email));
  return row === undefined ? null : asPerson(row);
}

export async function findPerson(db: Db, userId: string): Promise<Person | null> {
  const [row] = await db.select(columns).from(user).where(eq(user.id, userId));
  return row === undefined ? null : asPerson(row);
}

export async function saveLocaleOf(db: Db, userId: string, locale: Locale): Promise<void> {
  await db.update(user).set({ locale }).where(eq(user.id, userId));
}

export type WayIn = { providerId: string; accountId: string };

export async function listWaysIn(db: Db, userId: string): Promise<WayIn[]> {
  return db
    .select({ providerId: account.providerId, accountId: account.accountId })
    .from(account)
    .where(eq(account.userId, userId))
    .orderBy(account.createdAt, account.id);
}

export async function hasOpenInvitation(db: Db, email: string, now: Date): Promise<boolean> {
  const [found] = await db
    .select({ id: invitation.id })
    .from(invitation)
    .where(
      and(
        eq(sql`lower(${invitation.email})`, email),
        eq(invitation.status, "pending"),
        gt(invitation.expiresAt, now),
      ),
    )
    .limit(1);
  return found !== undefined;
}

export async function keepOnlyPassword(db: Db, userId: string, now: Date): Promise<void> {
  await runBatch(db, [
    db
      .delete(account)
      .where(and(eq(account.userId, userId), sql`${account.providerId} <> ${PASSWORD}`)),
    db.update(user).set({ emailVerified: true, updatedAt: now }).where(eq(user.id, userId)),
  ]);
}
