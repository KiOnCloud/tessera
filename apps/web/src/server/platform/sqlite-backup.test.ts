import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  backUpBeforeMigrating,
  backupFileFor,
  databaseFileOf,
  pendingMigrations,
} from "./sqlite-backup";

const allMigrations = resolve(import.meta.dirname, "../../../drizzle");
const at = new Date("2026-03-01T09:30:05.123Z");
const backupCommand = resolve(import.meta.dirname, "../../../scripts/backup-sqlite.ts");

function runBackupCommand(databaseUrl: string, target?: string) {
  return spawnSync(process.execPath, [backupCommand, ...(target === undefined ? [] : [target])], {
    env: { ...process.env, DATABASE_URL: databaseUrl },
    encoding: "utf8",
  });
}

let directory: string;
let databaseUrl: string;
let olderMigrations: string;

function withoutTheLatestMigration(): string {
  const folder = join(directory, "older");
  cpSync(allMigrations, folder, { recursive: true });
  const journalFile = join(folder, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalFile, "utf8"));
  journal.entries.pop();
  writeFileSync(journalFile, JSON.stringify(journal));
  return folder;
}

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "tessera-backup-"));
  databaseUrl = `file:${join(directory, "tessera.db")}`;
  olderMigrations = withoutTheLatestMigration();
});

const removeOnceLibsqlReleasesTheFile = (path: string) =>
  rm(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 }).catch(() => undefined);

afterEach(() => removeOnceLibsqlReleasesTheFile(directory));

test("only a database in a file can be backed up", () => {
  expect(databaseFileOf("file:./data/tessera.db")).toBe("./data/tessera.db");
  expect(databaseFileOf(":memory:")).toBeNull();
  expect(databaseFileOf("file::memory:")).toBeNull();
  expect(databaseFileOf("libsql://example.turso.io")).toBeNull();
});

test("a backup is named after the moment and the migration it precedes", () => {
  expect(backupFileFor(join("data", "tessera.db"), at, "before-0006_add_api_keys")).toBe(
    join("data", "backups", "tessera-2026-03-01T093005Z-before-0006_add_api_keys.db"),
  );
});

test("a new database is migrated without a backup, because there is nothing to lose", async () => {
  const client = createClient({ url: databaseUrl });

  expect(await backUpBeforeMigrating(client, databaseUrl, allMigrations, at)).toBeNull();
  expect((await pendingMigrations(client, allMigrations)).everMigrated).toBe(false);
  client.close();
});

test("a database with data is copied before a pending migration, and the copy holds the data", async () => {
  const client = createClient({ url: databaseUrl });
  await migrate(drizzle(client), { migrationsFolder: olderMigrations });
  await client.execute(
    "insert into app_meta (key, value, updated_at) values ('kept', 'before the upgrade', 1)",
  );
  expect(await backUpBeforeMigrating(client, databaseUrl, olderMigrations, at)).toBeNull();

  const backup = await backUpBeforeMigrating(client, databaseUrl, allMigrations, at);
  await migrate(drizzle(client), { migrationsFolder: allMigrations });
  await client.execute("delete from app_meta");
  client.close();

  expect(backup).not.toBeNull();
  expect(readdirSync(join(directory, "backups"))).toHaveLength(1);
  const restored = createClient({ url: `file:${backup}` });
  expect((await restored.execute("select value from app_meta where key = 'kept'")).rows).toEqual([
    { value: "before the upgrade" },
  ]);
  expect((await pendingMigrations(restored, allMigrations)).pending).toHaveLength(1);
  restored.close();
  expect(existsSync(backup ?? "")).toBe(true);
});

test("once every migration is applied nothing more is copied", async () => {
  const client = createClient({ url: databaseUrl });
  await migrate(drizzle(client), { migrationsFolder: allMigrations });

  expect(await pendingMigrations(client, allMigrations)).toEqual({
    everMigrated: true,
    pending: [],
  });
  expect(await backUpBeforeMigrating(client, databaseUrl, allMigrations, at)).toBeNull();
  expect(existsSync(join(directory, "backups"))).toBe(false);
  client.close();
});

test("the backup command copies the database of a running server, and never overwrites a backup", async () => {
  const client = createClient({ url: databaseUrl });
  await migrate(drizzle(client), { migrationsFolder: allMigrations });
  await client.execute(
    "insert into app_meta (key, value, updated_at) values ('kept', 'while the server runs', 1)",
  );

  const ran = runBackupCommand(databaseUrl);
  const target = ran.stdout.trim();
  const again = runBackupCommand(databaseUrl, target);
  client.close();

  expect(ran.status).toBe(0);
  expect(target).toMatch(/backups[\\/]tessera-.*-manual\.db$/);
  const restored = createClient({ url: `file:${target}` });
  expect((await restored.execute("select value from app_meta where key = 'kept'")).rows).toEqual([
    { value: "while the server runs" },
  ]);
  expect((await pendingMigrations(restored, allMigrations)).pending).toEqual([]);
  restored.close();
  expect(again.status).toBe(1);
  expect(again.stderr).toContain("already exists");
});

test("the backup command says what to change when the database is not a file", () => {
  const inMemory = runBackupCommand(":memory:");
  const absent = runBackupCommand(`file:${join(directory, "absent.db")}`);

  expect(inMemory.status).toBe(1);
  expect(inMemory.stderr).toContain("not a file on this machine");
  expect(absent.status).toBe(1);
  expect(absent.stderr).toContain("There is no database at");
  expect(existsSync(join(directory, "absent.db"))).toBe(false);
});
