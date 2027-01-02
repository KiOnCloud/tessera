import type { Db } from "../platform";
import type { BillingSettings } from "../platform/settings";
import { Refusal } from "../refusal";
import {
  grantedCredits,
  isKnownEvent,
  knownWorkspaces,
  listSubscribed,
  readServerId,
  recordEvent,
  type Subscribed,
  saveCredits,
  savePlan,
} from "../repo/plan";
import { limitsOf, type Plans, planSoldAs } from "./plans";
import {
  changeSubscription,
  type Fields,
  isFields,
  listLiveSubscriptions,
  listOrders,
  type Polar,
  textOf,
} from "./polar";

export type Billing = { db: Db; plans: Plans; polar: Polar };

const ORDERS_LOOKED_AT_MS = 35 * 24 * 60 * 60_000;
const PAID = ["paid", "refunded", "partially_refunded"];

export const billingWith = (
  db: Db,
  { plans, polar }: BillingSettings,
  ask?: typeof fetch,
): Billing => ({ db, plans, polar: { ...polar, fetch: ask } });

const metadataOf = (entry: Fields, name: string): string | null =>
  isFields(entry.metadata) ? textOf(entry.metadata[name]) : null;
const workspaceOf = (entry: Fields) => metadataOf(entry, "workspace_id");

const freePlan = ({ free }: Plans): Subscribed => ({
  planId: free.id,
  limits: limitsOf(free, null),
  subscriptionId: null,
  subscriptionStatus: null,
  productId: null,
  nextProductId: null,
  buyerId: null,
  periodEndsAt: null,
  endsWithPeriod: false,
});

const dateOf = (value: unknown): Date | null => {
  const at = new Date(textOf(value) ?? "");
  return Number.isNaN(at.getTime()) ? null : at;
};

function subscribedTo(plans: Plans, subscription: Fields): Subscribed | null {
  const productId = textOf(subscription.product_id);
  const sold = planSoldAs(plans, productId);
  const subscriptionId = textOf(subscription.id);
  if (sold === null || subscriptionId === null) return null;
  const seats = typeof subscription.seats === "number" ? subscription.seats : null;
  const pending = isFields(subscription.pending_update) ? subscription.pending_update : {};
  return {
    planId: sold.plan.id,
    limits: limitsOf(sold.plan, seats),
    subscriptionId,
    subscriptionStatus: textOf(subscription.status),
    productId,
    nextProductId: textOf(pending.product_id),
    buyerId: metadataOf(subscription, "buyer_id"),
    periodEndsAt: dateOf(subscription.current_period_end),
    endsWithPeriod: subscription.cancel_at_period_end === true,
  };
}

async function stopCharging(polar: Polar, subscriptionId: string, why: string): Promise<void> {
  try {
    await changeSubscription(polar, subscriptionId, { cancel_at_period_end: true });
    console.error(`${why}; it was set to end, and its payment may have to be refunded`, {
      subscriptionId,
    });
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    console.error(`${why}; it could not be set to end yet`, { subscriptionId });
  }
}

async function applySubscriptions(
  { db, plans, polar }: Billing,
  workspaceId: string,
  live: readonly Fields[],
  readAt: Date,
): Promise<void> {
  const rankOf = ({ planId }: Subscribed) => plans.all.findIndex(({ id }) => id === planId);
  const inOrder = (a: Subscribed, b: Subscribed) =>
    rankOf(b) - rankOf(a) ||
    Number(a.endsWithPeriod) - Number(b.endsWithPeriod) ||
    (a.subscriptionId ?? "").localeCompare(b.subscriptionId ?? "");
  const known = live.flatMap((subscription) => subscribedTo(plans, subscription) ?? []);
  if (known.length < live.length) {
    console.error("a live subscription sells a product that BILLING_PLANS does not name");
    if (known.length === 0) return;
  }
  const [best = freePlan(plans), ...others] = known.toSorted(inOrder);
  await savePlan(db, workspaceId, best, readAt);
  for (const { subscriptionId, endsWithPeriod } of others) {
    if (subscriptionId === null || endsWithPeriod) continue;
    await stopCharging(polar, subscriptionId, "a workspace has a second subscription");
  }
}

function refundedShare({ status, net_amount, refunded_amount }: Fields): number {
  if (status === "refunded") return 1;
  const paid = Number(net_amount);
  const refunded = Number(refunded_amount);
  return paid > 0 && refunded > 0 ? Math.min(refunded / paid, 1) : 0;
}

async function applyOrders(
  { db, plans }: Billing,
  orders: readonly Fields[],
  known: ReadonlySet<string>,
  now: Date,
): Promise<void> {
  for (const order of orders) {
    const workspaceId = workspaceOf(order);
    const orderId = textOf(order.id);
    const pack = plans.packs.find(({ product }) => product === order.product_id);
    if (pack === undefined || orderId === null || workspaceId === null) continue;
    if (!known.has(workspaceId) || !PAID.includes(textOf(order.status) ?? "")) continue;
    const credits = (await grantedCredits(db, orderId)) ?? pack.credits;
    const refunded = Math.ceil(credits * refundedShare(order));
    await saveCredits(db, { orderId, workspaceId, credits, refunded }, now);
  }
}

const packProducts = ({ packs }: Plans) => packs.map(({ product }) => product);

export async function syncWorkspace(
  billing: Billing,
  workspaceId: string,
  clock: () => Date,
): Promise<void> {
  const readAt = clock();
  const [live, orders] = await Promise.all([
    listLiveSubscriptions(billing.polar, workspaceId),
    listOrders(billing.polar, { workspaceId, products: packProducts(billing.plans) }),
  ]);
  const own = (entry: Fields) => workspaceOf(entry) === workspaceId;
  await applySubscriptions(billing, workspaceId, live.filter(own), readAt);
  await applyOrders(billing, orders.filter(own), new Set([workspaceId]), readAt);
}

export async function syncEverything(billing: Billing, clock: () => Date): Promise<void> {
  const { db, polar, plans } = billing;
  const readAt = clock();
  const after = new Date(readAt.getTime() - ORDERS_LOOKED_AT_MS);
  const [live, orders] = await Promise.all([
    listLiveSubscriptions(polar, null),
    listOrders(polar, { workspaceId: null, products: packProducts(plans), after }),
  ]);
  const byWorkspace = new Map<string, Fields[]>();
  for (const subscription of live) {
    const workspaceId = workspaceOf(subscription);
    if (workspaceId === null) continue;
    byWorkspace.set(workspaceId, [...(byWorkspace.get(workspaceId) ?? []), subscription]);
  }
  const named = [...byWorkspace.keys(), ...orders.flatMap((order) => workspaceOf(order) ?? [])];
  const known = await knownWorkspaces(db, named);
  const subscribed = [...byWorkspace.keys()].filter((id) => known.has(id));
  const listed = new Set(live.map(({ id }) => textOf(id)));
  const missed = new Set(
    (await listSubscribed(db))
      .filter(({ subscriptionId }) => !listed.has(subscriptionId))
      .map(({ workspaceId }) => workspaceId),
  );
  for (const workspaceId of missed) await syncWorkspace(billing, workspaceId, clock);
  for (const workspaceId of subscribed) {
    if (missed.has(workspaceId)) continue;
    await applySubscriptions(billing, workspaceId, byWorkspace.get(workspaceId) ?? [], readAt);
  }
  const serverId = await readServerId(db, readAt);
  for (const subscription of live) {
    const subscriptionId = textOf(subscription.id);
    const isOurs = metadataOf(subscription, "server_id") === serverId;
    const isHeld = known.has(workspaceOf(subscription) ?? "");
    if (!isOurs || isHeld || subscriptionId === null) continue;
    if (subscription.cancel_at_period_end === true) continue;
    await stopCharging(polar, subscriptionId, "a deleted workspace has a subscription");
  }
  await applyOrders(billing, orders, known, readAt);
}

export type PolarEvent = { id: string; type: string; workspaceId: string };

function parsed(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

export function readEvent(id: string, body: string): PolarEvent | null {
  const payload = parsed(body);
  if (!isFields(payload) || !isFields(payload.data)) return null;
  const type = textOf(payload.type) ?? "";
  const workspaceId = workspaceOf(payload.data);
  const concerns = type.startsWith("subscription.") || type.startsWith("order.");
  return concerns && workspaceId !== null ? { id, type, workspaceId } : null;
}

export async function receiveEvent(
  billing: Billing,
  { id, type, workspaceId }: PolarEvent,
  clock: () => Date,
): Promise<"applied" | "known" | "ignored"> {
  const { db } = billing;
  if (!(await knownWorkspaces(db, [workspaceId])).has(workspaceId)) return "ignored";
  if (await isKnownEvent(db, id)) return "known";
  await syncWorkspace(billing, workspaceId, clock);
  await recordEvent(db, { id, type }, clock());
  return "applied";
}
