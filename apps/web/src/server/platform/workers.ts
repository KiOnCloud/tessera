import { env as bindings, waitUntil } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "../db/schema";
import type { Mailer, Platform } from "./index";
import { readSettings } from "./settings";

const settings = readSettings({
  BETTER_AUTH_SECRET: bindings.BETTER_AUTH_SECRET,
  APP_URL: bindings.APP_URL,
  SIGNUP_MODE: bindings.SIGNUP_MODE,
  SIGNUP_ALLOWLIST: bindings.SIGNUP_ALLOWLIST,
  MAIL_FROM: bindings.MAIL_FROM,
});

function createEmailSendingMailer(): Mailer | null {
  const from = settings.mailFrom;
  if (from === undefined) return null;
  return {
    send: async (mail) => {
      await bindings.EMAIL.send({ from, ...mail });
    },
  };
}

export const platform: Platform = {
  db: drizzle(bindings.DB, { schema }),
  env: { runtime: "workers", ...settings },
  mailer: createEmailSendingMailer(),
  afterResponse: (task) => waitUntil(task),
};
