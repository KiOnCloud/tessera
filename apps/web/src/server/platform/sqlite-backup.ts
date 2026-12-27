import { mkdirSync, readFileSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import type { Client } from "@libsql/client";

type Journal = { entries: { tag: string; when: number }[] };

export function databaseFileOf(databaseUrl: string): string | null {
  const path = databaseUrl.startsWith("file:") ? databaseUrl.slice("file:".length) : "";
  return path === "" || path === ":memory:" ? null : path;
}

export async function pendingMigrations(
  client: Client,
  migrationsFolder: string,
): Promise<{ everMigrated: boolean; pending: string[] }> {
  const journal: Journal = JSON.parse(
    readFileSync(join(migrationsFolder, "meta", "_journal.json"), "utf8"),
  );
  const known = await client.execute(
    "select name from sqlite_master where type = 'table' and name = '__drizzle_migrations'",
  );
  if (known.rows.length === 0) {
    return { everMigrated: false, pending: journal.entries.map((entry) => entry.tag) };
  }
  const applied = await client.execute("select max(created_at) as last from __drizzle_migrations");
  const last = applied.rows[0]?.last;
  const lastApplied = last === null || last === undefined ? null : Number(last);
  return {
    everMigrated: lastApplied !== null,
    pending: journal.entries
      .filter((entry) => lastApplied === null || entry.when > lastApplied)
      .map((entry) => entry.tag),
  };
}

export function backupFileFor(databaseFile: string, now: Date, label: string): string {
  const stamp = now
    .toISOString()
    .replace(/\.\d+Z$/, "Z")
    .replaceAll(":", "");
  const name = basename(databaseFile, extname(databaseFile));
  return join(dirname(databaseFile), "backups", `${name}-${stamp}-${label}.db`);
}

export async function backUpTo(client: Client, target: string): Promise<void> {
  mkdirSync(dirname(target), { recursive: true });
  await client.execute({ sql: "vacuum into ?", args: [target] });
}

export async function backUpBeforeMigrating(
  client: Client,
  databaseUrl: string,
  migrationsFolder: string,
  now: Date,
): Promise<string | null> {
  const databaseFile = databaseFileOf(databaseUrl);
  if (databaseFile === null) return null;
  const { everMigrated, pending } = await pendingMigrations(client, migrationsFolder);
  const [first] = pending;
  if (!everMigrated || first === undefined) return null;
  const target = backupFileFor(databaseFile, now, `before-${first}`);
  await backUpTo(client, target);
  return target;
}
