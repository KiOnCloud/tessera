import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Client, createClient } from "@libsql/client";

const STARTS_WITHIN_MS = 30_000;

export type OwnServer = {
  url: string;
  ask: (query: string) => Promise<unknown>;
  restart: (
    between?: (database: Client) => Promise<void>,
    changed?: Record<string, string>,
  ) => Promise<void>;
  stop: () => Promise<void>;
};

export async function startOwnServer(
  port: number,
  settings: Record<string, string>,
): Promise<OwnServer> {
  const folder = mkdtempSync(join(tmpdir(), "tessera-e2e-"));
  const databaseUrl = `file:${join(folder, "tessera.db")}`;
  const url = `http://localhost:${port}`;
  const env = Object.assign({}, process.env, {
    PORT: String(port),
    APP_URL: url,
    DATABASE_URL: databaseUrl,
    STORAGE_DIR: join(folder, "files"),
    BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
    SIGNUP_MODE: "open",
    ...settings,
  });

  const start = async () => {
    const server = spawn(process.execPath, [".output/server/index.mjs"], { env, stdio: "ignore" });
    const giveUpAt = Date.now() + STARTS_WITHIN_MS;
    for (;;) {
      const answer = await fetch(`${url}/api/health`).catch(() => null);
      if (answer?.ok) return server;
      if (server.exitCode !== null || Date.now() > giveUpAt) {
        server.kill();
        throw new Error(`the server at ${url} did not start`);
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  };

  let running = await start();
  const stop = async () => {
    const gone = once(running, "exit");
    running.kill();
    await gone;
  };
  return {
    url,
    stop,
    ask: async (query) => {
      const database = createClient({ url: databaseUrl });
      const { rows } = await database.execute(query);
      database.close();
      return rows[0]?.[0];
    },
    restart: async (between, changed = {}) => {
      await stop();
      Object.assign(env, changed);
      if (between !== undefined) {
        const database = createClient({ url: databaseUrl });
        await between(database);
        database.close();
      }
      running = await start();
    },
  };
}
