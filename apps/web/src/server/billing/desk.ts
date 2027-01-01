import { usageMonth } from "../ai/usage";
import { Refusal } from "../refusal";
import { readUsage } from "../repo/ai-usage";
import {
  countMembers,
  countSeats,
  listPlansLeftBehind,
  nameOfBuyer,
  readServerId,
  readWorkspacePlan,
} from "../repo/plan";
import { isSold, isStepUp, PERIODS, type Period, type Plans, planSoldAs } from "./plans";
import { changeSubscription, openCheckout, openPortal, type Price, priceOf } from "./polar";
import { type Billing, syncWorkspace } from "./sync";

const SEATS_AT_MOST = 1000;

export type Offer = { product: string; price: Price | null };
export type PlanOffer = {
  id: string;
  name: string;
  words: number | null;
  credits: number | null;
  seats: number | "bought" | null;
  offers: Partial<Record<Period, Offer>>;
};
export type PackOffer = Offer & { credits: number };

export type PlanPage = {
  planId: string;
  planName: string;
  words: { used: number; limit: number | null; isCounting: boolean };
  credits: { used: number; limit: number | null; bought: number; month: string };
  seats: { used: number; limit: number | null; members: number };
  subscription: {
    status: "ok" | "past_due";
    period: Period;
    periodEndsAt: Date | null;
    endsWithPeriod: boolean;
    next: { name: string; period: Period } | null;
    buyer: string | null;
    isBuyer: boolean;
    sellsSeats: boolean;
  } | null;
  plans: PlanOffer[];
  packs: PackOffer[];
  canChange: boolean;
};

type Person = { id: string; email: string };
type Place = { workspaceId: string; buyer: Person };

export const offersOf = ({ plans, polar }: Omit<Billing, "db">, now: Date): Promise<PlanOffer[]> =>
  Promise.all(
    plans.all.map(async ({ month, year, ...plan }) => {
      const offers: PlanOffer["offers"] = {};
      for (const period of PERIODS) {
        const product = { month, year }[period];
        if (product !== null) {
          offers[period] = { product, price: await priceOf(polar, product, now) };
        }
      }
      return { ...plan, offers };
    }),
  );

export async function readPlanPage(
  billing: Billing,
  { workspaceId, buyer, canChange }: Place & { canChange: boolean },
  now: Date,
): Promise<PlanPage> {
  const { db, plans, polar } = billing;
  const month = usageMonth(now);
  const row = await readWorkspacePlan(db, workspaceId, now);
  const [usage, seats, members, buyerName, offers, packs] = await Promise.all([
    readUsage(db, workspaceId, month),
    countSeats(db, workspaceId, now),
    countMembers(db, workspaceId),
    nameOfBuyer(db, workspaceId),
    offersOf(billing, now),
    Promise.all(
      plans.packs.map(async ({ product, credits }) => ({
        product,
        credits,
        price: await priceOf(polar, product, now),
      })),
    ),
  ]);
  const plan = plans.all.find(({ id }) => id === row.planId) ?? plans.free;
  const sold = planSoldAs(plans, row.productId);
  const next = planSoldAs(plans, row.nextProductId);
  return {
    planId: plan.id,
    planName: plan.name,
    words: { used: row.words, limit: row.wordLimit, isCounting: row.countedAt === null },
    credits: { used: usage.tiles, limit: row.creditLimit, bought: row.creditsLeft, month },
    seats: { used: seats, limit: row.seatLimit, members },
    subscription:
      row.subscriptionId === null
        ? null
        : {
            status: row.subscriptionStatus === "past_due" ? "past_due" : "ok",
            period: sold?.period ?? "month",
            periodEndsAt: row.periodEndsAt,
            endsWithPeriod: row.endsWithPeriod,
            next: next === null ? null : { name: next.plan.name, period: next.period },
            buyer: buyerName,
            isBuyer: row.buyerId === buyer.id,
            sellsSeats: plan.seats === "bought",
          },
    plans: offers,
    packs,
    canChange,
  };
}

function seatsWanted(wanted: number, members: number): number {
  if (!Number.isInteger(wanted) || wanted < 1 || wanted > SEATS_AT_MOST) {
    throw new Refusal(400, "plan.refusal.seatNumber", { max: SEATS_AT_MOST });
  }
  if (wanted < members) throw new Refusal(409, "plan.refusal.seatsTaken", { members });
  return wanted;
}

export async function buy(
  billing: Billing,
  { workspaceId, buyer, returnTo }: Place & { returnTo: string },
  { product, seats }: { product: string; seats: number },
  clock: () => Date,
): Promise<string> {
  const { db, plans, polar } = billing;
  const serverId = await readServerId(db, clock());
  const order = { product, workspaceId, serverId, buyer, returnTo };
  if (plans.packs.some((pack) => pack.product === product)) {
    return openCheckout(polar, { ...order, seats: null });
  }
  const sold = planSoldAs(plans, product);
  if (sold === null || !isSold(sold.plan)) throw new Refusal(404, "plan.refusal.notSold");
  await syncWorkspace(billing, workspaceId, clock);
  const row = await readWorkspacePlan(db, workspaceId, clock());
  if (row.subscriptionId !== null) throw new Refusal(409, "plan.refusal.alreadyPaid");
  const members = await countMembers(db, workspaceId);
  if (sold.plan.seats !== null && sold.plan.seats !== "bought" && members > sold.plan.seats) {
    throw new Refusal(409, "plan.refusal.seatsTaken", { members });
  }
  const sellsSeats = sold.plan.seats === "bought";
  return openCheckout(polar, { ...order, seats: sellsSeats ? seatsWanted(seats, members) : null });
}

async function readPaid(billing: Billing, workspaceId: string, clock: () => Date) {
  await syncWorkspace(billing, workspaceId, clock);
  const row = await readWorkspacePlan(billing.db, workspaceId, clock());
  const sold = planSoldAs(billing.plans, row.productId);
  if (row.subscriptionId === null || sold === null) throw new Refusal(409, "plan.refusal.notPaid");
  return { ...row, subscriptionId: row.subscriptionId, sold };
}

export type PlanChange =
  | { kind: "plan"; product: string }
  | { kind: "seats"; seats: number }
  | { kind: "end" }
  | { kind: "keep" };

function requestFor(
  plans: Plans,
  row: Awaited<ReturnType<typeof readPaid>>,
  members: number,
  change: PlanChange,
) {
  if (change.kind === "end") return { cancel_at_period_end: true };
  if (change.kind === "keep") {
    return row.endsWithPeriod ? { cancel_at_period_end: false } : { pending_update: null };
  }
  if (row.endsWithPeriod) throw new Refusal(409, "plan.refusal.ending");
  if (change.kind === "seats") {
    if (row.sold.plan.seats !== "bought") throw new Refusal(409, "plan.refusal.noSeatsSold");
    const seats = seatsWanted(change.seats, members);
    const grows = seats > (row.seatLimit ?? 0);
    return { seats, proration_behavior: grows ? "invoice" : "prorate" } as const;
  }
  const wanted = planSoldAs(plans, change.product);
  if (wanted === null) throw new Refusal(404, "plan.refusal.notSold");
  if (change.product === row.productId) throw new Refusal(409, "plan.refusal.samePlan");
  if (wanted.plan.seats !== row.sold.plan.seats && typeof wanted.plan.seats === "number") {
    if (members > wanted.plan.seats) throw new Refusal(409, "plan.refusal.seatsTaken", { members });
  }
  const climbs = isStepUp(plans, row.sold, wanted);
  return {
    product_id: change.product,
    proration_behavior: climbs ? "invoice" : "next_period",
  } as const;
}

export async function changePlan(
  billing: Billing,
  workspaceId: string,
  change: PlanChange,
  clock: () => Date,
): Promise<void> {
  const row = await readPaid(billing, workspaceId, clock);
  if (change.kind === "keep" && (await nameOfBuyer(billing.db, workspaceId)) === null) {
    throw new Refusal(409, "plan.refusal.buyerGone");
  }
  const members = await countMembers(billing.db, workspaceId);
  const request = requestFor(billing.plans, row, members, change);
  await changeSubscription(billing.polar, row.subscriptionId, request);
  await syncWorkspace(billing, workspaceId, clock);
  const beginsToSellSeats =
    "product_id" in request &&
    request.proration_behavior === "invoice" &&
    row.sold.plan.seats !== "bought";
  const { planId, seatLimit } = await readWorkspacePlan(billing.db, workspaceId, clock());
  const now = billing.plans.all.find(({ id }) => id === planId);
  if (!beginsToSellSeats || now?.seats !== "bought" || (seatLimit ?? 0) >= members) return;
  await changeSubscription(billing.polar, row.subscriptionId, {
    seats: members,
    proration_behavior: "invoice",
  });
  await syncWorkspace(billing, workspaceId, clock);
}

export async function endPlanLeftBehind(
  billing: Billing,
  { workspaceId, buyerId }: { workspaceId: string; buyerId: string },
  clock: () => Date,
): Promise<void> {
  const left = await listPlansLeftBehind(billing.db, buyerId);
  if (!left.some((plan) => plan.workspaceId === workspaceId)) {
    throw new Refusal(403, "plan.refusal.notBuyer");
  }
  await changePlan(billing, workspaceId, { kind: "end" }, clock);
}

export async function visitPortal(
  billing: Billing,
  { workspaceId, buyer, returnTo }: Place & { returnTo: string },
  now: Date,
): Promise<string> {
  const { buyerId } = await readWorkspacePlan(billing.db, workspaceId, now);
  if (buyerId !== buyer.id) throw new Refusal(403, "plan.refusal.notBuyer");
  return openPortal(billing.polar, buyer.id, returnTo);
}
