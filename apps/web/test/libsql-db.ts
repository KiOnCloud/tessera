import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import * as schema from "../src/server/db/schema";
import type { Db } from "../src/server/platform";
import { createDirectoryStorage } from "../src/server/platform/directory-storage";
import type { FileStorage } from "../src/server/platform/storage";
import type { OlderTestDb } from "./older-test-db";

const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));

export async function createTestStorage(): Promise<FileStorage> {
  return createDirectoryStorage(mkdtempSync(join(tmpdir(), "tessera-files-")));
}

export async function createTestDb(): Promise<Db> {
  const db = drizzle(createClient({ url: ":memory:" }), { schema });
  await migrate(db, { migrationsFolder });
  return db;
}

export async function createTestDbBefore(migration: string): Promise<OlderTestDb> {
  const client = createClient({ url: ":memory:" });
  const files = readdirSync(migrationsFolder)
    .filter((name) => name.endsWith(".sql"))
    .sort();
  const first = files.findIndex((name) => name.startsWith(migration));
  const apply = async (names: readonly string[]) => {
    for (const name of names) {
      const statements = readFileSync(join(migrationsFolder, name), "utf8");
      for (const statement of statements.split("--> statement-breakpoint")) {
        await client.execute(statement);
      }
    }
  };
  await apply(files.slice(0, first));
  return {
    run: async (statement) => {
      await client.execute(statement);
    },
    migrate: async () => {
      await apply(files.slice(first));
      return drizzle(client, { schema });
    },
  };
}
