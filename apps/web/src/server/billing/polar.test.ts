import { expect, test, vi } from "vitest";
import { isSignedByPolar, listLiveSubscriptions, openCheckout, type Polar, priceOf } from "./polar";

const AT = new Date("2026-03-01T09:00:00Z");
const SENT = String(AT.getTime() / 1000);
const OLD_SECRET = "polar_whs_an-older-secret";
const ORDER = {
  product: "pro",
  seats: null,
  serverId: "server",
  workspaceId: "w1",
  buyer: { id: "u1", email: "mai@acme.test" },
  returnTo: "https://tessera.test/plan",
};

const polarThat = (answer: (request: Request) => Response | Promise<Response>): Polar => ({
  url: "https://polar.test",
  accessToken: "a-token",
  webhookSecret: OLD_SECRET,
  fetch: async (input, init) => answer(new Request(input, init)),
});

async function signedWith(key: string, body: string): Promise<Headers> {
  const encode = (text: string) => new TextEncoder().encode(text);
  const algorithm = { name: "HMAC", hash: "SHA-256" };
  const secret = await crypto.subtle.importKey("raw", encode(key), algorithm, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", secret, encode(`m1.${SENT}.${body}`));
  const written = btoa(String.fromCharCode(...new Uint8Array(signature)));
  return new Headers({
    "webhook-id": "m1",
    "webhook-timestamp": SENT,
    "webhook-signature": `v1,AAAA v1,${written}`,
  });
}

test("both ways in which Polar makes a key from the secret are accepted", async () => {
  const whole = await signedWith(OLD_SECRET, "{}");
  expect(await isSignedByPolar({ webhookSecret: OLD_SECRET }, whole, "{}", AT)).toBe(true);
  const decoded = await signedWith("plain", "{}");
  const newer = { webhookSecret: `whsec_${btoa("plain")}` };
  expect(await isSignedByPolar(newer, decoded, "{}", AT)).toBe(true);
  expect(await isSignedByPolar(newer, whole, "{}", AT)).toBe(false);
  const later = new Date(AT.getTime() + 301_000);
  expect(await isSignedByPolar(newer, decoded, "{}", later)).toBe(false);
  expect(await isSignedByPolar(newer, new Headers(), "{}", AT)).toBe(false);
});

test("a long list is read to its last page", async () => {
  const seen: string[] = [];
  const polar = polarThat((request) => {
    const { searchParams } = new URL(request.url);
    const page = Number(searchParams.get("page"));
    seen.push(`${searchParams.getAll("status")} ${page}`);
    return Response.json({ items: [{ id: `s${page}` }], pagination: { max_page: 3 } });
  });
  expect(await listLiveSubscriptions(polar, null)).toEqual([
    { id: "s1" },
    { id: "s2" },
    { id: "s3" },
  ]);
  expect(seen.at(-1)).toBe("active,trialing,past_due 3");
});

test("an answer that cannot be used is a refusal that says so, without the token in the log", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const unusable = [
    () => new Response("no", { status: 500 }),
    () => Response.json([]),
    () => Response.json({ url: "http://elsewhere.test/pay" }),
    () => Response.json({ url: "javascript:alert(1)" }),
  ];
  for (const answer of unusable) {
    await expect(openCheckout(polarThat(answer), ORDER)).rejects.toMatchObject({
      status: 503,
      message: expect.stringContaining("payment provider could not be reached"),
    });
  }
  expect(log).toHaveBeenCalledTimes(unusable.length);
  expect(JSON.stringify(log.mock.calls)).not.toContain("a-token");
  log.mockRestore();
});

test("a price is asked once in ten minutes, and a price that cannot be read is left out", async () => {
  let asked = 0;
  const polar = polarThat(() => {
    asked += 1;
    return Response.json({
      prices: [
        { amount_type: "fixed", price_amount: 100, price_currency: "usd", is_archived: true },
        { amount_type: "fixed", price_amount: 1900, price_currency: "usd" },
      ],
    });
  });
  const price = { amount: 1900, currency: "USD", perSeat: false };
  expect(await priceOf(polar, "kept", AT)).toEqual(price);
  expect(await priceOf(polar, "kept", AT)).toEqual(price);
  expect(asked).toBe(1);
  await priceOf(polar, "kept", new Date(AT.getTime() + 11 * 60_000));
  expect(asked).toBe(2);
  const custom = polarThat(() => Response.json({ prices: [{ amount_type: "custom" }] }));
  expect(await priceOf(custom, "custom", AT)).toBeNull();
});
