import { meterDb } from "../src/server/billing/meter";
import { readPlans } from "../src/server/billing/plans";
import { billingWith } from "../src/server/billing/sync";
import type { Db } from "../src/server/platform";
import type { BillingSettings } from "../src/server/platform/settings";
import { PACKS, PLANS, PRODUCTS } from "./billing-catalogue";
import { createStandInPolar, POLAR_SECRET, POLAR_TOKEN } from "./stand-in-polar";

export const POLAR_URL = "https://polar.test";

export const sellPlans = (db: Db) =>
  meterDb(db, readPlans(JSON.stringify(PLANS), JSON.stringify(PACKS)));

export function billingFixture(db: Db, clock: () => Date) {
  const plans = readPlans(JSON.stringify(PLANS), JSON.stringify(PACKS));
  const settings: BillingSettings = {
    plans,
    polar: { url: POLAR_URL, accessToken: POLAR_TOKEN, webhookSecret: POLAR_SECRET },
  };
  meterDb(db, plans);
  const polar = createStandInPolar(POLAR_URL, PRODUCTS, clock);
  return { settings, polar, billing: billingWith(db, settings, polar.asFetch) };
}
