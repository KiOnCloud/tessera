import { expect, test } from "vitest";
import type { PlanOffer } from "../billing/desk";
import type { SiteSettings } from "./document";
import { answerPricing, PRICING_PATHS } from "./pricing";
import { answerPublicPage } from "./serve";

const FREE: PlanOffer = {
  id: "free",
  name: "Free",
  words: 1000,
  credits: 10,
  seats: 1,
  offers: {},
};
const TEAM: PlanOffer = {
  id: "team",
  name: "Team <b>",
  words: null,
  credits: 500,
  seats: "bought",
  offers: {
    month: { product: "a", price: { amount: 850, currency: "USD", perSeat: true } },
    year: { product: "b", price: null },
  },
};
const SETTINGS: SiteSettings = {
  origin: "https://tessera.test",
  isOpenForSignUp: true,
  statusUrl: undefined,
  links: [],
  plans: async () => [FREE, TEAM],
};
const ask = (path: string, settings = SETTINGS) => {
  const request = new Request(`https://tessera.test${path}`);
  return {
    page: answerPublicPage(request, settings),
    pricing: answerPricing(request, settings),
  };
};

test("the pricing page shows each plan with what it holds and costs", async () => {
  const html = await (await ask("/pricing").pricing)?.text();
  expect(html).toContain("<h2>Free</h2><p><strong>Free</strong></p>");
  expect(html).toContain("<li>1,000 words</li><li>10 AI credits a month</li><li>1 person</li>");
  expect(html).toContain("<h2>Team &lt;b&gt;</h2>");
  expect(html).toContain("$8.50 for each person a month");
  expect(html).toContain("Price shown at checkout");
  expect(html).toContain('hreflang="vi" href="https://tessera.test/vi/pricing"');
  const inVietnamese = await (await ask("/vi/pricing").pricing)?.text();
  expect(inVietnamese).toContain("1.000 từ");
});

test("the pricing page exists only when plans are sold", async () => {
  const withoutPlans = { ...SETTINGS, plans: null };
  expect(ask("/pricing", withoutPlans)).toEqual({ page: null, pricing: null });
  for (const settings of [SETTINGS, withoutPlans]) {
    const home = await ask("/", settings).page?.text();
    const map = await ask("/sitemap.xml", settings).page?.text();
    const sells = settings.plans !== null;
    expect(home?.includes('href="/pricing"')).toBe(sells);
    expect(PRICING_PATHS.every((path) => map?.includes(`.test${path}<`))).toBe(sells);
  }
});
