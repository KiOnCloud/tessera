import { and, asc, count, eq, isNotNull, isNull, lt, lte, not, or, sql } from "drizzle-orm";
import { plansFor } from "../billing/meter";
import { type Limits, limitsOf } from "../billing/plans";
import { runBatch } from "../db/batch";
import {
  appMeta,
  billingEvent,
  type CountCursor,
  creditGrant,
  invitation,
  member,
  project,
  stringKey,
  translation,
  user,
  workspace,
  workspacePlan,
} from "../db/schema";
import type { Db } from "../platform";
import { Refusal } from "../refusal";
import { inJson } from "./string-filter";
import { countKeys, ensurePlan, PLAN_LIMIT, SOURCE, wordsRefused } from "./word-count";

const KEYS_AT_ONCE = 200;
const LAST_LOOK = "billing.last_look";
const SERVER_ID = "billing.server_id";
const FIRST_KEY: CountCursor = { projectId: "", namespace: "", name: "" };
const EVENTS_KEPT_MS = 30 * 24 * 60 * 60_000;

export type WorkspacePlan = typeof workspacePlan.$inferSelect;
export type Subscribed = {
  planId: string;
  limits: Limits;
  subscriptionId: string | null;
  subscriptionStatus: string | null;
  productId: string | null;
  nextProductId: string | null;
  buyerId: string | null;
  periodEndsAt: Date | null;
  endsWithPeriod: boolean;
};

const ofWorkspace = (workspaceId: string) => eq(workspacePlan.workspaceId, workspaceId);

export async function readWorkspacePlan(
  db: Db,
  workspaceId: string,
  now: Date,
): Promise<WorkspacePlan> {
  await runBatch(db, ensurePlan(db, workspaceId, now));
  const [row] = await db.select().from(workspacePlan).where(ofWorkspace(workspaceId));
  if (row === undefined) throw new Error("the workspace has no plan");
  return row;
}

export async function savePlan(
  db: Db,
  workspaceId: string,
  { limits, ...subscribed }: Subscribed,
  readAt: Date,
): Promise<void> {
  await runBatch(db, [
    ...ensurePlan(db, workspaceId, readAt),
    db
      .update(workspacePlan)
      .set({ ...subscribed, ...limits, readAt })
      .where(
        and(
          ofWorkspace(workspaceId),
          or(isNull(workspacePlan.readAt), lte(workspacePlan.readAt, readAt)),
        ),
      ),
  ]);
}

export async function applyLimits(db: Db): Promise<void> {
  const plans = plansFor(db);
  if (plans === null) return;
  await runBatch(
    db,
    plans.all.map((plan) => {
      const { seatLimit, ...limits } = limitsOf(plan, null);
      return db
        .update(workspacePlan)
        .set(plan.seats === "bought" ? limits : { ...limits, seatLimit })
        .where(eq(workspacePlan.planId, plan.id));
    }),
  );
}

export const listSubscribed = (
  db: Db,
): Promise<{ workspaceId: string; subscriptionId: string | null }[]> =>
  db
    .select({
      workspaceId: workspacePlan.workspaceId,
      subscriptionId: workspacePlan.subscriptionId,
    })
    .from(workspacePlan)
    .where(isNotNull(workspacePlan.subscriptionId));

export async function readServerId(db: Db, now: Date): Promise<string> {
  const named = { key: SERVER_ID, value: crypto.randomUUID(), updatedAt: now };
  await db.insert(appMeta).values(named).onConflictDoNothing();
  const [row] = await db.select().from(appMeta).where(eq(appMeta.key, SERVER_ID));
  return row?.value ?? named.value;
}

export async function knownWorkspaces(db: Db, ids: readonly string[]): Promise<Set<string>> {
  const rows = await db
    .select({ id: workspace.id })
    .from(workspace)
    .where(inJson(workspace.id, ids));
  return new Set(rows.map(({ id }) => id));
}

const mayLeave = sql`${workspacePlan.subscriptionId} is not null and ${workspacePlan.endsWithPeriod} = 0`;

export async function paidPlanOf(db: Db, workspaceId: string): Promise<boolean> {
  if (plansFor(db) === null) return false;
  const [row] = await db
    .select({ id: workspacePlan.workspaceId })
    .from(workspacePlan)
    .where(and(ofWorkspace(workspaceId), mayLeave));
  return row !== undefined;
}

const isMember = (userId: string) => sql`exists (select 1 from member own
  where own.workspace_id = ${workspacePlan.workspaceId} and own.user_id = ${userId})`;
const hasOthers = (userId: string) => sql`exists (select 1 from member other
  where other.workspace_id = ${workspacePlan.workspaceId} and other.user_id <> ${userId})`;

export async function plansHeldBy(db: Db, userId: string): Promise<string[]> {
  if (plansFor(db) === null) return [];
  const goesWithAccount = and(isMember(userId), not(hasOthers(userId)));
  const rows = await db
    .select({ name: workspace.name })
    .from(workspacePlan)
    .innerJoin(workspace, eq(workspace.id, workspacePlan.workspaceId))
    .where(and(or(eq(workspacePlan.buyerId, userId), goesWithAccount), mayLeave))
    .orderBy(workspace.name);
  return rows.map(({ name }) => name);
}

export type PlanLeftBehind = { workspaceId: string; workspaceName: string };

export async function listPlansLeftBehind(db: Db, buyerId: string): Promise<PlanLeftBehind[]> {
  if (plansFor(db) === null) return [];
  return db
    .select({ workspaceId: workspace.id, workspaceName: workspace.name })
    .from(workspacePlan)
    .innerJoin(workspace, eq(workspace.id, workspacePlan.workspaceId))
    .where(and(eq(workspacePlan.buyerId, buyerId), mayLeave, not(isMember(buyerId))))
    .orderBy(workspace.name);
}

export async function nameOfBuyer(db: Db, workspaceId: string): Promise<string | null> {
  const [row] = await db
    .select({ name: user.name })
    .from(workspacePlan)
    .innerJoin(user, eq(user.id, workspacePlan.buyerId))
    .where(ofWorkspace(workspaceId));
  return row?.name ?? null;
}

export async function countSeats(
  db: Db,
  workspaceId: string,
  now: Date,
  exceptEmail = "",
): Promise<number> {
  const [row] = await db
    .select({
      seats: sql<number>`(select count(*) from ${member} where ${member.organizationId} = ${workspaceId})
      + (select count(*) from ${invitation} where ${invitation.organizationId} = ${workspaceId}
          and ${invitation.status} = 'pending' and ${invitation.expiresAt} > ${now.getTime()}
          and lower(${invitation.email}) <> ${exceptEmail.toLowerCase()})`,
    })
    .from(sql`(select 1)`);
  return Number(row?.seats ?? 0);
}

export async function countMembers(db: Db, workspaceId: string): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(member)
    .where(eq(member.organizationId, workspaceId));
  return row?.total ?? 0;
}

export async function requireRoomForWords(db: Db, workspaceId: string, now: Date): Promise<void> {
  if (plansFor(db) === null) return;
  const { words, wordLimit, countedAt } = await readWorkspacePlan(db, workspaceId, now);
  if (countedAt !== null && wordLimit !== null && words >= wordLimit) {
    throw wordsRefused({ words, wordLimit });
  }
}

export const seatsRefused = (limit: number) =>
  new Refusal(PLAN_LIMIT, "plan.refusal.seats", { limit });

export async function requireSeat(
  db: Db,
  workspaceId: string,
  email: string,
  now: Date,
): Promise<void> {
  if (plansFor(db) === null) return;
  const { seatLimit } = await readWorkspacePlan(db, workspaceId, now);
  if (seatLimit === null) return;
  if ((await countSeats(db, workspaceId, now, email)) + 1 > seatLimit) {
    throw seatsRefused(seatLimit);
  }
}

export const takeSeat = (db: Db, workspaceId: string, memberId: string, now: Date) =>
  plansFor(db) === null
    ? []
    : [
        ...ensurePlan(db, workspaceId, now),
        db
          .update(workspacePlan)
          .set({
            refused: sql`case when exists (select 1 from member where id = ${memberId})
              and (select count(*) from member where workspace_id = ${workspaceId})
                > ${workspacePlan.seatLimit}
              then 1 else 0 end`,
          })
          .where(ofWorkspace(workspaceId)),
      ];

export type PaidOrder = {
  orderId: string;
  workspaceId: string;
  credits: number;
  refunded: number;
};

export async function grantedCredits(db: Db, orderId: string): Promise<number | null> {
  const [row] = await db
    .select({ credits: creditGrant.credits })
    .from(creditGrant)
    .where(eq(creditGrant.orderId, orderId));
  return row?.credits ?? null;
}

export async function saveCredits(
  db: Db,
  { orderId, workspaceId, credits, refunded }: PaidOrder,
  now: Date,
): Promise<void> {
  const held = sql`(select credits from credit_grant where order_id = ${orderId})`;
  const givenBack = sql`(select refunded from credit_grant where order_id = ${orderId})`;
  await runBatch(db, [
    ...ensurePlan(db, workspaceId, now),
    db
      .update(workspacePlan)
      .set({
        creditsLeft: sql`max(${workspacePlan.creditsLeft}
          + case when ${held} is null then ${credits} else 0 end
          - max(min(${refunded}, coalesce(${held}, ${credits})) - coalesce(${givenBack}, 0), 0), 0)`,
      })
      .where(ofWorkspace(workspaceId)),
    db
      .insert(creditGrant)
      .values({
        orderId,
        workspaceId,
        credits,
        refunded: Math.min(refunded, credits),
        createdAt: now,
      })
      .onConflictDoUpdate({
        target: creditGrant.orderId,
        set: {
          refunded: sql`max(${creditGrant.refunded}, min(${refunded}, ${creditGrant.credits}))`,
        },
      }),
  ]);
}

export async function isKnownEvent(db: Db, id: string): Promise<boolean> {
  const [row] = await db
    .select({ id: billingEvent.id })
    .from(billingEvent)
    .where(eq(billingEvent.id, id));
  return row !== undefined;
}

export async function recordEvent(
  db: Db,
  event: { id: string; type: string },
  receivedAt: Date,
): Promise<void> {
  await db
    .insert(billingEvent)
    .values({ ...event, receivedAt })
    .onConflictDoNothing();
}

export async function forgetEvents(db: Db, now: Date): Promise<void> {
  await db
    .delete(billingEvent)
    .where(lt(billingEvent.receivedAt, new Date(now.getTime() - EVENTS_KEPT_MS)));
}

export async function ensurePlansEverywhere(db: Db): Promise<void> {
  const plans = plansFor(db);
  if (plans === null) return;
  const { wordLimit, creditLimit, seatLimit } = limitsOf(plans.free, null);
  await db
    .insert(workspacePlan)
    .select(
      sql`select id, ${plans.free.id}, ${wordLimit}, ${creditLimit}, ${seatLimit}, 0, null, null,
        0, 0, null, null, null, null, null, null, 0, null from workspace where true`,
    )
    .onConflictDoNothing();
}

export async function noteLook(db: Db, now: Date): Promise<Date | null> {
  const [last] = await db.select().from(appMeta).where(eq(appMeta.key, LAST_LOOK));
  const look = { value: now.toISOString(), updatedAt: now };
  await db
    .insert(appMeta)
    .values({ key: LAST_LOOK, ...look })
    .onConflictDoUpdate({ target: appMeta.key, set: look });
  return last?.updatedAt ?? null;
}

export async function recountEverything(db: Db): Promise<void> {
  await db.update(workspacePlan).set({ countedAt: null, countCursor: null });
}

export async function recountSince(db: Db, before: Date): Promise<void> {
  await db
    .update(workspacePlan)
    .set({ countCursor: FIRST_KEY })
    .where(and(isNull(workspacePlan.countCursor), lt(workspacePlan.countedAt, before)));
}

export async function countNextKeys(db: Db, now: Date): Promise<"done" | "again"> {
  const [next] = await db
    .select({ workspaceId: workspacePlan.workspaceId, cursor: workspacePlan.countCursor })
    .from(workspacePlan)
    .where(or(isNull(workspacePlan.countedAt), sql`${workspacePlan.countCursor} is not null`))
    .orderBy(asc(workspacePlan.countedAt), asc(workspacePlan.workspaceId))
    .limit(1);
  if (next === undefined) return "done";
  const { workspaceId } = next;
  const after = next.cursor ?? FIRST_KEY;
  const [current] = await db
    .select({ id: project.id, sourceLang: project.sourceLang })
    .from(project)
    .where(
      and(
        eq(project.workspaceId, workspaceId),
        isNull(project.deletedAt),
        sql`(${project.id} > ${after.projectId} or (${project.id} = ${after.projectId}
          and exists (select 1 from string_key later where later.project_id = ${project.id}
            and (later.namespace, later.name) > (${after.namespace}, ${after.name}))))`,
      ),
    )
    .orderBy(project.id)
    .limit(1);
  if (current === undefined) {
    await db
      .update(workspacePlan)
      .set({
        countedAt: now,
        countCursor: null,
        words: sql`(select coalesce(sum(word_count.counted), 0) from word_count
          join string_key on string_key.id = word_count.key_id
          join project on project.id = string_key.project_id and project.deleted_at is null
          where project.workspace_id = ${workspaceId})`,
      })
      .where(ofWorkspace(workspaceId));
    return "again";
  }
  const from = current.id === after.projectId ? after : FIRST_KEY;
  const keys = await db
    .select({
      id: stringKey.id,
      namespace: stringKey.namespace,
      name: stringKey.name,
      sourceText: stringKey.sourceText,
    })
    .from(stringKey)
    .where(
      and(
        eq(stringKey.projectId, current.id),
        sql`(${stringKey.namespace}, ${stringKey.name}) > (${from.namespace}, ${from.name})`,
      ),
    )
    .orderBy(stringKey.namespace, stringKey.name)
    .limit(KEYS_AT_ONCE);
  const ids = keys.map(({ id }) => id);
  const texts = await db
    .select({ keyId: translation.keyId, lang: translation.lang, text: translation.text })
    .from(translation)
    .where(inJson(translation.keyId, ids));
  const last = keys.at(-1);
  await runBatch(db, [
    ...countKeys(
      db,
      { workspaceId, sourceLang: current.sourceLang },
      [
        ...keys.map(({ id, sourceText }) => ({ keyId: id, lang: SOURCE, text: sourceText })),
        ...texts,
      ],
      ids,
    ),
    db
      .update(workspacePlan)
      .set({
        countCursor: {
          projectId: current.id,
          namespace: last?.namespace ?? "",
          name: last?.name ?? "",
        },
      })
      .where(ofWorkspace(workspaceId)),
  ]);
  return "again";
}
