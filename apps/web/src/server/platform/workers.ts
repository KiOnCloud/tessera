import { env as bindings, waitUntil } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import { meterDb } from "../billing/meter";
import * as schema from "../db/schema";
import { createBucketStorage } from "./bucket-storage";
import type { Mailer, Platform } from "./index";
import { createFetchOutbound, createFetchReader } from "./outbound-fetch";
import { readSettings } from "./settings";

const edgeCache = (caches as unknown as { default: Cache }).default;

const settings = readSettings({
  BETTER_AUTH_SECRET: bindings.BETTER_AUTH_SECRET,
  APP_URL: bindings.APP_URL,
  SIGNUP_MODE: bindings.SIGNUP_MODE,
  SIGNUP_ALLOWLIST: bindings.SIGNUP_ALLOWLIST,
  MAIL_FROM: bindings.MAIL_FROM,
  GUIDE_MAIL_FROM: bindings.GUIDE_MAIL_FROM,
  SUMMARY_TO: bindings.SUMMARY_TO,
  SITE_LINKS: bindings.SITE_LINKS,
  STATUS_URL: bindings.STATUS_URL,
  ANTHROPIC_API_KEY: bindings.ANTHROPIC_API_KEY,
  ANTHROPIC_BASE_URL: bindings.ANTHROPIC_BASE_URL,
  AI_MODEL: bindings.AI_MODEL,
  AI_MONTHLY_CELL_LIMIT: bindings.AI_MONTHLY_CELL_LIMIT,
  AI_SECOND_MODELS: bindings.AI_SECOND_MODELS,
  OPENAI_API_KEY: bindings.OPENAI_API_KEY,
  OPENAI_BASE_URL: bindings.OPENAI_BASE_URL,
  GEMINI_API_KEY: bindings.GEMINI_API_KEY,
  GEMINI_BASE_URL: bindings.GEMINI_BASE_URL,
  FEATURES: bindings.FEATURES,
  WEBHOOK_PRIVATE_HOSTS: bindings.WEBHOOK_PRIVATE_HOSTS,
  GOOGLE_CLIENT_ID: bindings.GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET: bindings.GOOGLE_CLIENT_SECRET,
  GITHUB_CLIENT_ID: bindings.GITHUB_CLIENT_ID,
  GITHUB_CLIENT_SECRET: bindings.GITHUB_CLIENT_SECRET,
  BILLING_PLANS: bindings.BILLING_PLANS,
  BILLING_CREDIT_PACKS: bindings.BILLING_CREDIT_PACKS,
  POLAR_ACCESS_TOKEN: bindings.POLAR_ACCESS_TOKEN,
  POLAR_WEBHOOK_SECRET: bindings.POLAR_WEBHOOK_SECRET,
  POLAR_API_URL: bindings.POLAR_API_URL,
  CLIENT_ADDRESS_HEADER: "cf-connecting-ip",
});

function createEmailSendingMailer(): Mailer | null {
  const from = settings.mailFrom;
  if (from === undefined) return null;
  return {
    send: async (mail) => {
      await bindings.EMAIL.send({ ...mail, from: mail.from ?? from });
    },
  };
}

const db = drizzle(bindings.DB, { schema });
if (settings.billing !== null) meterDb(db, settings.billing.plans);

export const platform: Platform = {
  db,
  env: { runtime: "workers", ...settings },
  mailer: createEmailSendingMailer(),
  storage: createBucketStorage(bindings.FILES),
  sendOutbound: createFetchOutbound(settings.webhookPrivateHosts),
  readOutbound: createFetchReader([]),
  sharedCache: {
    match: (url) => edgeCache.match(url),
    put: (url, response) => edgeCache.put(url, response),
  },
  allowsRead: async (network) => (await bindings.LIVE_LIMITER.limit({ key: network })).success,
  afterResponse: (task) => waitUntil(task),
  everyMinute: () => {},
};
