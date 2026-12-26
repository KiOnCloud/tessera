import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { createTransport } from "nodemailer";
import * as schema from "../db/schema";
import type { Mailer, Platform } from "./index";
import { readSettings } from "./settings";

const databaseUrl = process.env.DATABASE_URL ?? "file:./data/tessera.db";
const migrationsFolder = process.env.MIGRATIONS_DIR ?? "./drizzle";
const settings = readSettings(process.env);

if (databaseUrl.startsWith("file:")) {
  mkdirSync(dirname(databaseUrl.slice("file:".length)), { recursive: true });
}

const db = drizzle(createClient({ url: databaseUrl }), { schema });
await migrate(db, { migrationsFolder });

function createSmtpMailer(): Mailer | null {
  const smtpUrl = process.env.SMTP_URL?.trim();
  const from = settings.mailFrom;
  if (!smtpUrl || from === undefined) return null;
  const transport = createTransport(smtpUrl);
  return {
    send: async (mail) => {
      await transport.sendMail({ from, ...mail });
    },
  };
}

export const platform: Platform = {
  db,
  env: { runtime: "node", ...settings },
  mailer: createSmtpMailer(),
  afterResponse: (task) => {
    task.catch(() => {
      console.error("background task failed");
    });
  },
};
