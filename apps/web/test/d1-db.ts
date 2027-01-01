import { applyD1Migrations, reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "../src/server/db/schema";
import type { Db } from "../src/server/platform";
import type { OlderTestDb } from "./older-test-db";

export async function createTestDb(): Promise<Db> {
  await reset();
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  return drizzle(env.DB, { schema });
}

export async function createTestDbBefore(migration: string): Promise<OlderTestDb> {
  await reset();
  const first = env.TEST_MIGRATIONS.findIndex(({ name }) => name.startsWith(migration));
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS.slice(0, first));
  return {
    run: async (statement) => {
      await env.DB.prepare(statement).run();
    },
    migrate: async () => {
      await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
      return drizzle(env.DB, { schema });
    },
  };
}
