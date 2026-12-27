import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import * as schema from "../db/schema";
import type { Platform } from "./index";

const databaseUrl = process.env.DATABASE_URL ?? "file:./data/tessera.db";
const migrationsFolder = process.env.MIGRATIONS_DIR ?? "./drizzle";

if (databaseUrl.startsWith("file:")) {
  mkdirSync(dirname(databaseUrl.slice("file:".length)), { recursive: true });
}

const db = drizzle(createClient({ url: databaseUrl }), { schema });
await migrate(db, { migrationsFolder });

export const platform: Platform = {
  db,
  env: { runtime: "node" },
  afterResponse: (task) => {
    task.catch((error: unknown) => {
      console.error("background task failed", error);
    });
  },
};
