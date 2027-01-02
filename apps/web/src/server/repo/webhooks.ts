import { WEBHOOK_SECRET_MARK, WEBHOOK_TEST, type WebhookEventType } from "@tessera/core/webhooks";
import { and, count, desc, eq, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { runBatch, type Statement } from "../db/batch";
import { type DeliveryProblem, user, webhook, webhookDelivery } from "../db/schema";
import type { Db } from "../platform";
import { Refusal } from "../refusal";
import { type Sealer, toBase64 } from "../seal";
import { jobInsert } from "./jobs";
import type { Project } from "./projects";
import { bodyOf, DELIVERY_JOB, newEventId } from "./webhook-events";

export const MAX_WEBHOOKS = 10;
export const DELIVERIES_SHOWN = 50;
const SECRET_BYTES = 32;
const DAY_MS = 24 * 60 * 60_000;
const DELIVERIES_KEPT_MS = 7 * DAY_MS;

export type WebhookInput = { url: string; events: readonly WebhookEventType[]; active: boolean };
export type Webhook = {
  id: string;
  url: string;
  events: WebhookEventType[];
  active: boolean;
  failures: number;
  createdAt: number;
  createdBy: string | null;
};
export type Delivery = {
  id: string;
  eventId: string;
  type: string;
  attempts: number;
  responseStatus: number | null;
  problem: DeliveryProblem | null;
  createdAt: number;
  attemptedAt: number | null;
  state: "waiting" | "delivered" | "failed";
};

const inProject = (target: Project, webhookId: string) =>
  and(eq(webhook.projectId, target.id), eq(webhook.id, webhookId));

export async function listWebhooks(db: Db, target: Project): Promise<Webhook[]> {
  const rows = await db
    .select({
      id: webhook.id,
      url: webhook.url,
      events: webhook.events,
      active: webhook.active,
      failures: webhook.failures,
      createdAt: webhook.createdAt,
      createdBy: user.name,
    })
    .from(webhook)
    .leftJoin(user, eq(user.id, webhook.createdBy))
    .where(eq(webhook.projectId, target.id))
    .orderBy(webhook.createdAt, webhook.id);
  return rows.map((row) => ({ ...row, createdAt: row.createdAt.getTime() }));
}

export async function createWebhook(
  db: Db,
  target: Project,
  { url, events }: Omit<WebhookInput, "active">,
  sealer: Sealer,
  actorId: string,
  now: Date,
): Promise<{ id: string; secret: string }> {
  const [held] = await db
    .select({ total: count() })
    .from(webhook)
    .where(eq(webhook.projectId, target.id));
  if ((held?.total ?? 0) >= MAX_WEBHOOKS) {
    throw new Refusal(409, "refusal.tooManyWebhooks", { max: MAX_WEBHOOKS });
  }
  const id = crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(SECRET_BYTES));
  const secret = `${WEBHOOK_SECRET_MARK}${toBase64(bytes)}`;
  await db.insert(webhook).values({
    id,
    projectId: target.id,
    url,
    events: [...events],
    sealedSecret: await sealer.seal(secret),
    createdAt: now,
    createdBy: actorId,
  });
  return { id, secret };
}

const requireFound = (rows: readonly unknown[]) => {
  if (rows.length === 0) throw new Refusal(404, "refusal.webhookGone");
};

export async function updateWebhook(
  db: Db,
  target: Project,
  webhookId: string,
  { url, events, active }: WebhookInput,
): Promise<void> {
  requireFound(
    await db
      .update(webhook)
      .set({ url, events: [...events], active, failures: 0, heldUntil: null })
      .where(inProject(target, webhookId))
      .returning({ id: webhook.id }),
  );
}

export async function deleteWebhook(db: Db, target: Project, webhookId: string): Promise<void> {
  requireFound(
    await db.delete(webhook).where(inProject(target, webhookId)).returning({ id: webhook.id }),
  );
}

const sendJob = (db: Db, deliveryId: string, now: Date): Statement =>
  jobInsert(db, {
    id: `webhook:${deliveryId}`,
    kind: DELIVERY_JOB,
    payload: { deliveryId },
    runAt: now,
  });

export async function sendTest(
  db: Db,
  target: Project,
  webhookId: string,
  now: Date,
): Promise<void> {
  const [found] = await db
    .select({ active: webhook.active })
    .from(webhook)
    .where(inProject(target, webhookId));
  if (found === undefined) throw new Refusal(404, "refusal.webhookGone");
  if (!found.active) throw new Refusal(409, "refusal.webhookOff");
  const id = crypto.randomUUID();
  const event = { type: WEBHOOK_TEST, data: { message: "This webhook works." } } as const;
  await runBatch(db, [
    db.insert(webhookDelivery).values({
      id,
      webhookId,
      eventId: newEventId(),
      type: event.type,
      body: bodyOf(target, { event, by: "person", now }),
      createdAt: now,
    }),
    sendJob(db, id, now),
  ]);
}

const stateOf = (row: { deliveredAt: Date | null; gaveUpAt: Date | null }): Delivery["state"] => {
  if (row.deliveredAt !== null) return "delivered";
  return row.gaveUpAt === null ? "waiting" : "failed";
};

export async function listDeliveries(
  db: Db,
  target: Project,
  webhookId: string,
): Promise<Delivery[]> {
  const rows = await db
    .select({ delivery: webhookDelivery })
    .from(webhookDelivery)
    .innerJoin(webhook, eq(webhook.id, webhookDelivery.webhookId))
    .where(inProject(target, webhookId))
    .orderBy(desc(webhookDelivery.createdAt), webhookDelivery.id)
    .limit(DELIVERIES_SHOWN);
  return rows.map(({ delivery }) => ({
    id: delivery.id,
    eventId: delivery.eventId,
    type: delivery.type,
    attempts: delivery.attempts,
    responseStatus: delivery.responseStatus,
    problem: delivery.problem,
    createdAt: delivery.createdAt.getTime(),
    attemptedAt: delivery.attemptedAt?.getTime() ?? null,
    state: stateOf(delivery),
  }));
}

export async function sendAgain(
  db: Db,
  target: Project,
  deliveryId: string,
  now: Date,
): Promise<void> {
  const [found] = await db
    .select({ active: webhook.active })
    .from(webhookDelivery)
    .innerJoin(webhook, eq(webhook.id, webhookDelivery.webhookId))
    .where(
      and(
        eq(webhookDelivery.id, deliveryId),
        eq(webhook.projectId, target.id),
        or(isNotNull(webhookDelivery.deliveredAt), isNotNull(webhookDelivery.gaveUpAt)),
      ),
    );
  if (found === undefined) throw new Refusal(404, "refusal.deliveryGone");
  if (!found.active) throw new Refusal(409, "refusal.webhookOff");
  await runBatch(db, [
    db
      .update(webhookDelivery)
      .set({ attempts: 0, deliveredAt: null, gaveUpAt: null, responseStatus: null, problem: null })
      .where(eq(webhookDelivery.id, deliveryId)),
    sendJob(db, deliveryId, now),
  ]);
}

export type DueDelivery = {
  id: string;
  webhookId: string;
  url: string;
  sealedSecret: string;
  active: boolean;
  failures: number;
  heldUntil: Date | null;
  eventId: string;
  type: string;
  body: string;
  attempts: number;
  createdAt: Date;
};

const isOpen = and(isNull(webhookDelivery.deliveredAt), isNull(webhookDelivery.gaveUpAt));

export async function findDueDelivery(db: Db, deliveryId: string): Promise<DueDelivery | null> {
  const [row] = await db
    .select({
      id: webhookDelivery.id,
      webhookId: webhook.id,
      url: webhook.url,
      sealedSecret: webhook.sealedSecret,
      active: webhook.active,
      failures: webhook.failures,
      heldUntil: webhook.heldUntil,
      eventId: webhookDelivery.eventId,
      type: webhookDelivery.type,
      body: webhookDelivery.body,
      attempts: webhookDelivery.attempts,
      createdAt: webhookDelivery.createdAt,
    })
    .from(webhookDelivery)
    .innerJoin(webhook, eq(webhook.id, webhookDelivery.webhookId))
    .where(and(eq(webhookDelivery.id, deliveryId), isOpen));
  return row ?? null;
}

export async function startAttempt(db: Db, due: DueDelivery, now: Date): Promise<void> {
  await db
    .update(webhookDelivery)
    .set({ attempts: due.attempts + 1, attemptedAt: now })
    .where(eq(webhookDelivery.id, due.id));
}

export async function markDelivered(
  db: Db,
  due: DueDelivery,
  responseStatus: number,
  now: Date,
): Promise<void> {
  await runBatch(db, [
    db
      .update(webhookDelivery)
      .set({ deliveredAt: now, responseStatus, problem: null })
      .where(eq(webhookDelivery.id, due.id)),
    db.update(webhook).set({ failures: 0, heldUntil: null }).where(eq(webhook.id, due.webhookId)),
  ]);
}

export async function markFailed(
  db: Db,
  due: DueDelivery,
  failure: {
    problem: DeliveryProblem;
    responseStatus: number | null;
    holdUntil: Date | null;
    gaveUpAt: Date | null;
  },
): Promise<void> {
  const { problem, responseStatus, holdUntil, gaveUpAt } = failure;
  await runBatch(db, [
    db
      .update(webhookDelivery)
      .set({ problem, responseStatus, gaveUpAt })
      .where(eq(webhookDelivery.id, due.id)),
    db
      .update(webhook)
      .set({ failures: sql`${webhook.failures} + 1`, heldUntil: holdUntil })
      .where(eq(webhook.id, due.webhookId)),
  ]);
}

export async function giveUpDelivery(
  db: Db,
  due: DueDelivery,
  problem: DeliveryProblem | null,
  now: Date,
): Promise<void> {
  await db
    .update(webhookDelivery)
    .set({ gaveUpAt: now, ...(problem === null ? {} : { problem }) })
    .where(eq(webhookDelivery.id, due.id));
}

export async function forgetDeliveries(db: Db, now: Date): Promise<void> {
  await db
    .delete(webhookDelivery)
    .where(lt(webhookDelivery.createdAt, new Date(now.getTime() - DELIVERIES_KEPT_MS)));
}
