import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { runnerImport } from "vite";

const appDir = fileURLToPath(new URL("..", import.meta.url));

async function load<Module>(path: string): Promise<Module> {
  const loaded = await runnerImport<Module>(resolve(appDir, path), {
    configFile: false,
    root: appDir,
    logLevel: "error",
  });
  return loaded.module;
}

const { values: options } = parseArgs({ options: { workspace: { type: "string" } } });
const databaseUrl = process.env.DATABASE_URL ?? "file:./data/tessera.db";
if (databaseUrl.startsWith("file:")) {
  mkdirSync(dirname(databaseUrl.slice("file:".length)), { recursive: true });
}

const schema = await load<typeof import("../src/server/db/schema")>("src/server/db/schema.ts");
const demo = await load<typeof import("../src/server/demo-project")>("src/server/demo-project.ts");
const strings = await load<typeof import("../src/server/repo/strings")>(
  "src/server/repo/strings.ts",
);

const client = createClient({ url: databaseUrl });
const db = drizzle(client, { schema });
await migrate(db, { migrationsFolder: resolve(appDir, "drizzle") });

const workspaces = await client.execute("select id, name from workspace order by created_at");
const wanted = options.workspace;
const workspace = workspaces.rows.find((row) => wanted === undefined || row.name === wanted);
if (workspace === undefined) {
  console.error(
    wanted === undefined
      ? "No workspace yet. Start the app, sign up and create a workspace, then run this again."
      : `No workspace is named "${wanted}".`,
  );
  process.exit(1);
}

const workspaceId = String(workspace.id);
const existing = await client.execute({
  sql: "select slug from project where workspace_id = ? and name = ?",
  args: [workspaceId, demo.DEMO_PROJECT.name],
});
if (existing.rows.length > 0) {
  console.info(
    `${demo.DEMO_PROJECT.name} is already in ${workspace.name} at /p/${existing.rows[0]?.slug}.`,
  );
  process.exit(0);
}

const project = await demo.seedDemoProject(db, workspaceId, null, new Date());
const coverage = await strings.getCoverage(db, project);
console.info(`Added ${project.name} to ${workspace.name} at /p/${project.slug}.`);
for (const entry of coverage) {
  console.info(`  ${entry.lang}: ${entry.percent}% approved of ${entry.total} keys`);
}
