import { applyD1Migrations, reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "../src/server/db/schema";
import type { Db } from "../src/server/platform";

export async function createTestDb(): Promise<Db> {
  await reset();
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  return drizzle(env.DB, { schema });
}
