type Entry = Record<string, unknown>;
type Product = { id: string; amount: number; perSeat?: boolean };
type Answer = { status: number; body: unknown };

export const POLAR_TOKEN = "stand-in-polar-token";
export const POLAR_SECRET = "whsec_c3RhbmQtaW4tcG9sYXItc2VjcmV0";

const MONTH_MS = 30 * 24 * 60 * 60_000;
const LIVE = ["active", "trialing", "past_due"];

const isEntry = (value: unknown): value is Entry =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const entryOf = (value: unknown): Entry => (isEntry(value) ? value : {});

async function signatureOf(signed: string): Promise<string> {
  const secret = Uint8Array.from(atob(POLAR_SECRET.slice("whsec_".length)), (character) =>
    character.charCodeAt(0),
  );
  const algorithm = { name: "HMAC", hash: "SHA-256" };
  const key = await crypto.subtle.importKey("raw", secret, algorithm, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(signed));
  return `v1,${btoa(String.fromCharCode(...new Uint8Array(signature)))}`;
}

export function createStandInPolar(
  url: string,
  products: readonly Product[],
  clock: () => Date = () => new Date(),
) {
  const checkouts = new Map<string, Entry>();
  const subscriptions = new Map<string, Entry>();
  const orders = new Map<string, Entry>();
  const asked: { method: string; path: string; body: Entry }[] = [];
  const state = { isDown: false, declinesCards: false, declinesChanges: false };
  const perSeat = (product: unknown) => products.find(({ id }) => id === product)?.perSeat === true;

  const list = (entries: Iterable<Entry>, query: URLSearchParams): Answer => {
    const wanted = (name: string) => query.getAll(name);
    const workspace = query.get("metadata[workspace_id]");
    const found = [...entries].filter(
      (entry) =>
        (workspace === null || entryOf(entry.metadata).workspace_id === workspace) &&
        (wanted("status").length === 0 || wanted("status").includes(String(entry.status))) &&
        (wanted("product_id").length === 0 ||
          wanted("product_id").includes(String(entry.product_id))),
    );
    const limit = Number(query.get("limit"));
    const from = (Number(query.get("page")) - 1) * limit;
    const pagination = { total_count: found.length, max_page: Math.ceil(found.length / limit) };
    return { status: 200, body: { items: found.slice(from, from + limit), pagination } };
  };

  const change = (subscription: Entry, wanted: Entry): Answer => {
    if (wanted.proration_behavior === "invoice" && state.declinesCards) {
      return { status: 402, body: { error: "PaymentFailed" } };
    }
    if ("product_id" in wanted && wanted.proration_behavior === "next_period") {
      subscription.pending_update = { product_id: wanted.product_id };
    } else if ("product_id" in wanted) {
      subscription.product_id = wanted.product_id;
      subscription.pending_update = null;
      if (!perSeat(wanted.product_id)) subscription.seats = null;
      else subscription.seats ??= 1;
    }
    if ("seats" in wanted) subscription.seats = wanted.seats;
    if ("cancel_at_period_end" in wanted) {
      subscription.cancel_at_period_end = wanted.cancel_at_period_end;
    }
    if (wanted.pending_update === null) subscription.pending_update = null;
    return { status: 200, body: subscription };
  };

  const answer = (
    method: string,
    address: string,
    token: string | null,
    body: Entry = {},
  ): Answer => {
    const { pathname, searchParams } = new URL(address, url);
    asked.push({ method, path: pathname, body });
    if (state.isDown) return { status: 500, body: {} };
    if (token !== `Bearer ${POLAR_TOKEN}`) return { status: 401, body: {} };
    const [, , kind = "", id = ""] = pathname.split("/");
    if (method === "GET" && kind === "products") {
      const product = products.find((known) => known.id === id);
      if (product === undefined) return { status: 404, body: {} };
      const { amount } = product;
      const price = product.perSeat
        ? {
            amount_type: "seat_based",
            price_currency: "usd",
            seat_tiers: { tiers: [{ min_seats: 1, max_seats: null, price_per_seat: amount }] },
          }
        : { amount_type: "fixed", price_currency: "usd", price_amount: amount };
      return { status: 200, body: { id, prices: [price] } };
    }
    if (method === "GET" && kind === "subscriptions") {
      return list(subscriptions.values(), searchParams);
    }
    if (method === "GET" && kind === "orders") return list(orders.values(), searchParams);
    if (method === "POST" && kind === "checkouts") {
      const checkoutId = crypto.randomUUID();
      checkouts.set(checkoutId, body);
      return { status: 201, body: { id: checkoutId, url: `${url}/checkout/${checkoutId}` } };
    }
    if (method === "POST" && kind === "customer-sessions") {
      const to = encodeURIComponent(String(body.return_url));
      return { status: 201, body: { customer_portal_url: `${url}/portal?back=${to}` } };
    }
    const subscription = subscriptions.get(id);
    if (method === "PATCH" && state.declinesChanges) return { status: 500, body: {} };
    if (method === "PATCH" && subscription !== undefined) return change(subscription, body);
    return { status: 404, body: {} };
  };

  const pay = (checkoutId: string): { kind: "subscription" | "order"; entry: Entry } => {
    const checkout = checkouts.get(checkoutId);
    if (checkout === undefined) throw new Error("no such checkout");
    const [product] = Array.isArray(checkout.products) ? checkout.products : [];
    const { metadata, seats = null } = checkout;
    const id = crypto.randomUUID();
    if (String(product).startsWith("pack")) {
      const amount = products.find((known) => known.id === product)?.amount ?? 0;
      const order = {
        id,
        metadata,
        product_id: product,
        status: "paid",
        net_amount: amount,
        refunded_amount: 0,
      };
      orders.set(id, order);
      return { kind: "order", entry: order };
    }
    const subscription = {
      id,
      metadata,
      product_id: product,
      seats,
      status: "active",
      cancel_at_period_end: false,
      pending_update: null,
      current_period_end: new Date(clock().getTime() + MONTH_MS).toISOString(),
    };
    subscriptions.set(id, subscription);
    return { kind: "subscription", entry: subscription };
  };

  const eventAbout = async (type: string, data: Entry, id: string = crypto.randomUUID()) => {
    const body = JSON.stringify({ type, data });
    const sentAt = String(Math.floor(clock().getTime() / 1000));
    return {
      method: "POST",
      body,
      headers: {
        "content-type": "application/json",
        "webhook-id": id,
        "webhook-timestamp": sentAt,
        "webhook-signature": await signatureOf(`${id}.${sentAt}.${body}`),
      },
    };
  };

  const asFetch: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const text = await request.text();
    const given = text === "" ? {} : entryOf(JSON.parse(text));
    const { status, body } = answer(
      request.method,
      request.url,
      request.headers.get("authorization"),
      given,
    );
    return Response.json(body, { status });
  };

  const live = () => [...subscriptions.values()].filter(({ status }) => LIVE.includes(`${status}`));

  return { state, asked, subscriptions, orders, checkouts, live, answer, pay, eventAbout, asFetch };
}

export type StandInPolar = ReturnType<typeof createStandInPolar>;
