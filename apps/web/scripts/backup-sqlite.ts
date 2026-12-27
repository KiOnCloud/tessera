import { existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { backupFileFor, databaseFileOf } from "../src/server/platform/sqlite-backup.ts";

const databaseUrl = process.env.DATABASE_URL ?? "file:./data/tessera.db";
const databaseFile = databaseFileOf(databaseUrl);

function stop(message: string): never {
  console.error(message);
  process.exit(1);
}

if (databaseFile === null) {
  stop(
    `DATABASE_URL is "${databaseUrl}", which is not a file on this machine. Back up a remote libSQL database with the tools of its host.`,
  );
}
if (!existsSync(databaseFile)) {
  stop(
    `There is no database at ${resolve(databaseFile)}. Set DATABASE_URL to the file the server uses, for example file:/data/tessera.db.`,
  );
}

const target = resolve(process.argv[2] ?? backupFileFor(databaseFile, new Date(), "manual"));
if (existsSync(target)) {
  stop(`${target} already exists. Choose another file name; a backup is never overwritten.`);
}

mkdirSync(dirname(target), { recursive: true });
const database = new DatabaseSync(databaseFile, { readOnly: true });
database.prepare("vacuum into ?").run(target);
database.close();
console.info(target);
