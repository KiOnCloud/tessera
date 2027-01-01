import { Refusal } from "../refusal";

export type Polar = {
  url: string;
  accessToken: string;
  webhookSecret: string;
  fetch?: typeof fetch | undefined;
};
export type Fields = Readonly<Record<string, unknown>>;
export type Proration = "invoice" | "next_period" | "prorate";
export type Price = { amount: number; currency: string; perSeat: boolean };

const API_VERSION = "2026-04";
const PATIENCE_MS = 10_000;
const CHARGE_PATIENCE_MS = 30_000;
const PAGE_SIZE = 100;
const PAGES_AT_MOST = 200;
const PRICES_KEPT_MS = 10 * 60_000;
const SIGNED_WITHIN_S = 5 * 60;
const SIGNATURES_AT_MOST = 8;
export const LIVE_STATUSES = ["active", "trialing", "past_due"] as const;

export const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);
export const textOf = (value: unknown): string | null =>
  typeof value === "string" && value !== "" ? value : null;

const unavailable = () => new Refusal(503, "plan.refusal.provider");

class PolarAnswer extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`Polar answered ${status}`);
    this.name = "PolarAnswer";
    this.status = status;
  }
}

type Call = { method?: "GET" | "POST" | "PATCH"; body?: Fields; patienceMs?: number };

async function ask(polar: Polar, path: string, call: Call = {}): Promise<Fields> {
  const { method = "GET", body, patienceMs = PATIENCE_MS } = call;
  const response = await (polar.fetch ?? fetch)(`${polar.url}${path}`, {
    method,
    redirect: "manual",
    headers: {
      authorization: `Bearer ${polar.accessToken}`,
      "polar-version": API_VERSION,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(patienceMs),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new PolarAnswer(response.status);
  }
  const answer: unknown = await response.json();
  if (!isFields(answer)) throw new Error("Polar's answer is not an object");
  return answer;
}

const noteFailure = (what: string, error: unknown) =>
  console.error(
    `Polar could not ${what}`,
    error instanceof PolarAnswer ? error.status : error instanceof Error ? error.name : "unknown",
  );

async function asking<Answer>(what: string, run: () => Promise<Answer>): Promise<Answer> {
  try {
    return await run();
  } catch (error) {
    noteFailure(what, error);
    throw unavailable();
  }
}

type Query = (readonly [string, string])[];

async function listAll(polar: Polar, path: string, query: Query): Promise<Fields[]> {
  const found: Fields[] = [];
  for (let page = 1; page <= PAGES_AT_MOST; page++) {
    const search = new URLSearchParams([
      ...query.map(([name, value]) => [name, value]),
      ["limit", String(PAGE_SIZE)],
      ["page", String(page)],
    ]);
    const { items, pagination } = await ask(polar, `${path}?${search}`);
    if (!Array.isArray(items) || !isFields(pagination)) {
      throw new Error("Polar's answer is not a list");
    }
    found.push(...items.filter(isFields));
    if (!(Number(pagination.max_page) > page)) return found;
  }
  throw new Error("Polar's list does not end");
}

const ofWorkspace = (workspaceId: string | null): Query =>
  workspaceId === null ? [] : [["metadata[workspace_id]", workspaceId]];

export const listLiveSubscriptions = (polar: Polar, workspaceId: string | null) =>
  asking("list subscriptions", () =>
    listAll(polar, "/v1/subscriptions/", [
      ...ofWorkspace(workspaceId),
      ...LIVE_STATUSES.map((status) => ["status", status] as const),
      ["sorting", "-started_at"],
    ]),
  );

export async function listOrders(
  polar: Polar,
  {
    workspaceId,
    products,
    after,
  }: { workspaceId: string | null; products: readonly string[]; after?: Date },
): Promise<Fields[]> {
  if (products.length === 0) return [];
  const since: Query = after === undefined ? [] : [["created_after", after.toISOString()]];
  return asking("list orders", () =>
    listAll(polar, "/v1/orders/", [
      ...ofWorkspace(workspaceId),
      ...products.map((product) => ["product_id", product] as const),
      ...since,
      ["sorting", "-created_at"],
    ]),
  );
}

const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)[:/]/;

function pageAddress(polar: Polar, value: unknown): string {
  const address = textOf(value) ?? "";
  const isSafe =
    address.startsWith("https://") || (LOCAL.test(`${polar.url}/`) && LOCAL.test(address));
  if (!isSafe) throw new Error("Polar's answer has no address of a page");
  return address;
}

export type CheckoutOrder = {
  product: string;
  seats: number | null;
  workspaceId: string;
  serverId: string;
  buyer: { id: string; email: string };
  returnTo: string;
};

export const openCheckout = (polar: Polar, order: CheckoutOrder): Promise<string> =>
  asking("open a checkout", async () => {
    const { url } = await ask(polar, "/v1/checkouts/", {
      method: "POST",
      body: {
        products: [order.product],
        ...(order.seats === null ? {} : { seats: order.seats }),
        external_customer_id: order.buyer.id,
        customer_email: order.buyer.email,
        metadata: {
          workspace_id: order.workspaceId,
          buyer_id: order.buyer.id,
          server_id: order.serverId,
        },
        success_url: order.returnTo,
        return_url: order.returnTo,
      },
    });
    return pageAddress(polar, url);
  });

export const openPortal = (polar: Polar, buyerId: string, returnTo: string): Promise<string> =>
  asking("open the customer portal", async () => {
    const answer = await ask(polar, "/v1/customer-sessions/", {
      method: "POST",
      body: { external_customer_id: buyerId, return_url: returnTo },
    });
    return pageAddress(polar, answer.customer_portal_url);
  });

export type SubscriptionChange =
  | { product_id: string; proration_behavior: Proration }
  | { seats: number; proration_behavior: Proration }
  | { cancel_at_period_end: boolean }
  | { pending_update: null };

export async function changeSubscription(
  polar: Polar,
  subscriptionId: string,
  change: SubscriptionChange,
): Promise<void> {
  const charges = "proration_behavior" in change && change.proration_behavior === "invoice";
  try {
    await ask(polar, `/v1/subscriptions/${encodeURIComponent(subscriptionId)}`, {
      method: "PATCH",
      body: change,
      patienceMs: charges ? CHARGE_PATIENCE_MS : PATIENCE_MS,
    });
  } catch (error) {
    noteFailure("change a subscription", error);
    const status = error instanceof PolarAnswer ? error.status : null;
    if (status === 402) throw new Refusal(409, "plan.refusal.card");
    const isRefused = status !== null && status >= 400 && status < 500;
    if (charges && !isRefused) throw new Refusal(503, "plan.refusal.unconfirmed");
    throw unavailable();
  }
}

const isAmount = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0;

function priceIn(product: Fields): Price | null {
  const prices = Array.isArray(product.prices) ? product.prices.filter(isFields) : [];
  for (const price of prices) {
    const currency = textOf(price.price_currency);
    if (price.is_archived === true || currency === null || !/^[a-z]{3}$/i.test(currency)) continue;
    const tiers = isFields(price.seat_tiers) ? price.seat_tiers.tiers : null;
    const [firstTier] = (Array.isArray(tiers) ? tiers.filter(isFields) : []).sort(
      (a, b) => Number(a.min_seats) - Number(b.min_seats),
    );
    const isFixed = price.amount_type === "fixed";
    const amount = isFixed ? price.price_amount : firstTier?.price_per_seat;
    if (isAmount(amount)) return { amount, currency: currency.toUpperCase(), perSeat: !isFixed };
  }
  return null;
}

const keptPrices = new Map<string, { price: Price | null; until: number }>();

export async function priceOf(polar: Polar, product: string, now: Date): Promise<Price | null> {
  const address = `${polar.url} ${product}`;
  const kept = keptPrices.get(address);
  if (kept !== undefined && kept.until > now.getTime()) return kept.price;
  try {
    const price = priceIn(await ask(polar, `/v1/products/${encodeURIComponent(product)}`));
    keptPrices.set(address, { price, until: now.getTime() + PRICES_KEPT_MS });
    return price;
  } catch (error) {
    noteFailure("show a price", error);
    return null;
  }
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> | null {
  try {
    return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
  } catch {
    return null;
  }
}

const encode = (value: string) => new TextEncoder().encode(value);

async function signingKeys(secret: string): Promise<CryptoKey[]> {
  const decoded = secret.startsWith("whsec_") ? fromBase64(secret.slice("whsec_".length)) : null;
  const raw = [...(decoded === null || decoded.length === 0 ? [] : [decoded]), encode(secret)];
  return Promise.all(
    raw.map((key) =>
      crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["verify"]),
    ),
  );
}

export async function isSignedByPolar(
  { webhookSecret }: Pick<Polar, "webhookSecret">,
  headers: Headers,
  body: string,
  now: Date,
): Promise<boolean> {
  const id = headers.get("webhook-id");
  const sentAt = headers.get("webhook-timestamp") ?? "";
  if (id === null || !/^\d{1,12}$/.test(sentAt)) return false;
  if (Math.abs(now.getTime() / 1000 - Number(sentAt)) > SIGNED_WITHIN_S) return false;
  const signatures = (headers.get("webhook-signature") ?? "")
    .split(" ")
    .filter((entry) => entry.startsWith("v1,"))
    .slice(0, SIGNATURES_AT_MOST)
    .map((entry) => fromBase64(entry.slice("v1,".length)))
    .filter((signature) => signature !== null);
  const signed = encode(`${id}.${sentAt}.${body}`);
  for (const key of await signingKeys(webhookSecret)) {
    for (const signature of signatures) {
      if (await crypto.subtle.verify("HMAC", key, signature, signed)) return true;
    }
  }
  return false;
}
