import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { createTransport } from "nodemailer";
import { meterDb } from "../billing/meter";
import * as schema from "../db/schema";
import { createDirectoryStorage } from "./directory-storage";
import type { Mailer, Platform } from "./index";
import { createNodeOutbound, createNodeReader } from "./outbound-node";
import { createReadLimit } from "./read-limit";
import { readSettings } from "./settings";
import { backUpBeforeMigrating } from "./sqlite-backup";

const READS_PER_MINUTE = 1200;
const databaseUrl = process.env.DATABASE_URL ?? "file:./data/tessera.db";
const storageFolder = process.env.STORAGE_DIR ?? "./data/files";
const migrationsFolder = process.env.MIGRATIONS_DIR ?? "./drizzle";
const settings = readSettings(process.env);

if (databaseUrl.startsWith("file:")) {
  mkdirSync(dirname(databaseUrl.slice("file:".length)), { recursive: true });
}

const client = createClient({ url: databaseUrl });
const db = drizzle(client, { schema });
if (settings.billing !== null) meterDb(db, settings.billing.plans);
const backup = await backUpBeforeMigrating(client, databaseUrl, migrationsFolder, new Date());
if (backup !== null) {
  console.info(`the database was copied to ${backup} before applying new migrations`);
}
await migrate(db, { migrationsFolder });

function createSmtpMailer(): Mailer | null {
  const smtpUrl = process.env.SMTP_URL?.trim();
  const from = settings.mailFrom;
  if (!smtpUrl || from === undefined) return null;
  const transport = createTransport(smtpUrl);
  return {
    send: async (mail) => {
      await transport.sendMail({ ...mail, from: mail.from ?? from });
    },
  };
}

export const platform: Platform = {
  db,
  env: { runtime: "node", ...settings },
  mailer: createSmtpMailer(),
  storage: createDirectoryStorage(storageFolder),
  sendOutbound: createNodeOutbound(settings.webhookPrivateHosts),
  readOutbound: createNodeReader([]),
  sharedCache: null,
  allowsRead: createReadLimit(READS_PER_MINUTE, () => Date.now()),
  afterResponse: (task) => {
    task.catch(() => {
      console.error("background task failed");
    });
  },
  everyMinute: (task) => {
    const run = () => {
      task().catch((error: unknown) => {
        console.error("scheduled work failed", error instanceof Error ? error.name : "unknown");
      });
    };
    setInterval(run, 60_000).unref();
    run();
  },
};
