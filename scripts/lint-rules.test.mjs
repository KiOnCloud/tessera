import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

const scriptsDir = dirname(fileURLToPath(import.meta.url));
const fixturesDir = join(scriptsDir, "lint-fixtures");
const biomeBin = createRequire(import.meta.url).resolve("@biomejs/biome/bin/biome");

const restrictedImports = "lint/style/noRestrictedImports";
const nodeModules = "lint/correctness/noNodejsModules";
const processEnv = "lint/style/noProcessEnv";

const route = "apps/web/src/routes";
const component = "apps/web/src/components";
const hook = "apps/web/src/hooks";
const repo = "apps/web/src/server/repo";
const schema = "apps/web/src/server/db";
const platform = "apps/web/src/server/platform";
const ai = "apps/web/src/server/ai";
const core = "packages/core/src";
const cli = "packages/cli/src/commands";
const cliRoot = "packages/cli/src";
const sdk = "packages/react/src";
const appRoot = "apps/web";
const appScript = "apps/web/scripts";

/**
 * @typedef {{ fixture: string, rule: string | null, at: string[], hint?: string, as?: string }} Case
 * @type {Case[]}
 */
const cases = [
  {
    fixture: "import-drizzle.ts",
    rule: restrictedImports,
    hint: "server/repo",
    at: [route, component, hook, core],
  },
  { fixture: "import-drizzle.ts", rule: null, at: [repo, schema, platform] },
  { fixture: "import-drizzle-subpath.ts", rule: restrictedImports, at: [route, hook, core] },
  { fixture: "import-drizzle-subpath.ts", rule: null, at: [repo, schema, platform] },
  {
    fixture: "import-libsql.ts",
    rule: restrictedImports,
    hint: "server/platform",
    at: [route, hook, repo, schema, core],
  },
  { fixture: "import-libsql.ts", rule: null, at: [platform] },
  {
    fixture: "import-nodemailer.ts",
    rule: restrictedImports,
    hint: "server/platform",
    at: [route, hook, repo, schema, core],
  },
  { fixture: "import-nodemailer.ts", rule: null, at: [platform] },
  {
    fixture: "import-cloudflare.ts",
    rule: restrictedImports,
    at: [route, hook, repo, schema, core],
  },
  { fixture: "import-cloudflare.ts", rule: null, at: [platform] },
  {
    fixture: "import-anthropic.ts",
    rule: restrictedImports,
    hint: "server/ai",
    at: [route, component, hook, repo, schema, platform, core],
  },
  { fixture: "import-anthropic.ts", rule: null, at: [ai] },
  {
    fixture: "import-anthropic-subpath.ts",
    rule: restrictedImports,
    at: [route, hook, repo, platform, core],
  },
  { fixture: "import-anthropic-subpath.ts", rule: null, at: [ai] },
  { fixture: "import-drizzle.ts", rule: restrictedImports, hint: "server/repo", at: [ai, cli] },
  { fixture: "import-anthropic.ts", rule: restrictedImports, hint: "server/ai", at: [cli] },
  { fixture: "import-libsql.ts", rule: restrictedImports, hint: "server/platform", at: [ai] },
  { fixture: "import-node-builtin.ts", rule: nodeModules, at: [route, hook, repo, schema, core] },
  { fixture: "import-node-builtin.ts", rule: null, at: [platform, appRoot, appScript, cli] },
  {
    fixture: "read-process-env.ts",
    rule: processEnv,
    at: [route, hook, repo, schema, ai, core, cli],
  },
  { fixture: "cli-entry.ts", rule: null, at: [cliRoot], as: "index.ts" },
  { fixture: "cli-entry.ts", rule: processEnv, at: [cli, core] },
  { fixture: "cli-entry.ts", rule: "lint/suspicious/noConsole", at: [cli] },
  { fixture: "read-process-env.ts", rule: null, at: [platform, appRoot, appScript] },
  {
    fixture: "use-effect.ts",
    rule: restrictedImports,
    hint: "apps/web/src/hooks",
    at: [route, component, repo, schema, platform, core],
  },
  { fixture: "use-effect.ts", rule: null, at: [hook] },
  { fixture: "use-layout-effect.ts", rule: restrictedImports, at: [route, component, platform] },
  { fixture: "use-layout-effect.ts", rule: null, at: [hook] },
  {
    fixture: "react-namespace.ts",
    rule: restrictedImports,
    at: [route, component, repo, platform],
  },
  { fixture: "react-namespace.ts", rule: null, at: [hook] },
  { fixture: "react-default.ts", rule: restrictedImports, at: [route, component, repo, platform] },
  { fixture: "react-default.ts", rule: null, at: [hook] },
  { fixture: "use-state.ts", rule: null, at: [route, component, hook] },
  {
    fixture: "import-from-app.ts",
    rule: restrictedImports,
    hint: "packages/core",
    at: [core, cli],
  },
  {
    fixture: "import-openai.ts",
    rule: restrictedImports,
    hint: "ai/vendors",
    at: [ai, repo, route],
  },
  { fixture: "import-from-core.ts", rule: restrictedImports, hint: "MIT licence", at: [sdk] },
  { fixture: "import-from-core.ts", rule: null, at: [cli, route] },
  {
    fixture: "use-effect.ts",
    rule: restrictedImports,
    hint: "packages/react/src/hooks.ts",
    at: [sdk],
  },
  { fixture: "use-effect.ts", rule: null, at: [sdk], as: "hooks.ts" },
  { fixture: "explicit-any.ts", rule: "lint/suspicious/noExplicitAny", at: [route, core, appRoot] },
  {
    fixture: "non-null-assertion.ts",
    rule: "lint/style/noNonNullAssertion",
    at: [route, core, appRoot],
  },
  {
    fixture: "console-log.ts",
    rule: "lint/suspicious/noConsole",
    at: [route, platform, core, cli],
  },
  { fixture: "console-error.ts", rule: null, at: [route, platform, core] },
  {
    fixture: "floating-promise.ts",
    rule: "lint/nursery/noFloatingPromises",
    at: [route, repo, core, appRoot],
  },
  { fixture: "awaited-promise.ts", rule: null, at: [route, repo, core, appRoot] },
];

const placements = cases.flatMap(({ fixture, rule, at, hint, as }, caseIndex) =>
  at.map((directory) => ({
    fixture,
    rule,
    hint,
    directory,
    file: `${directory}/${as ?? `case-${caseIndex}-${fixture}`}`,
  })),
);

/** @type {Map<string, Array<{ category: string, text: string }>>} */
const diagnosticsByFile = new Map();
/** @type {string} */
let workDir;

beforeAll(() => {
  workDir = mkdtempSync(join(tmpdir(), "tessera-lint-"));
  const config = JSON.parse(readFileSync(join(scriptsDir, "..", "biome.json"), "utf8"));
  delete config.$schema;
  delete config.vcs;
  writeFileSync(join(workDir, "biome.json"), JSON.stringify(config));
  for (const placement of placements) {
    const target = join(workDir, placement.file);
    mkdirSync(dirname(target), { recursive: true });
    cpSync(join(fixturesDir, placement.fixture), target);
  }
  const run = spawnSync(
    process.execPath,
    [biomeBin, "lint", "--reporter=json", "--max-diagnostics=none", "."],
    { cwd: workDir, encoding: "utf8" },
  );
  const report = JSON.parse(run.stdout.slice(run.stdout.indexOf("{")));
  for (const diagnostic of report.diagnostics) {
    const file = String(diagnostic.location.path).replaceAll("\\", "/");
    const known = diagnosticsByFile.get(file) ?? [];
    known.push({ category: diagnostic.category, text: JSON.stringify(diagnostic) });
    diagnosticsByFile.set(file, known);
  }
}, 120_000);

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true });
});

describe("lint rules catch their violation fixtures", () => {
  for (const placement of placements) {
    const expectation = placement.rule ? `is rejected by ${placement.rule}` : "is accepted";
    test(`${placement.fixture} in ${placement.directory} ${expectation}`, () => {
      const diagnostics = diagnosticsByFile.get(placement.file) ?? [];
      const categories = diagnostics.map((diagnostic) => diagnostic.category);
      if (placement.rule === null) {
        expect(categories).toEqual([]);
        return;
      }
      expect(categories).toContain(placement.rule);
      if (placement.hint) {
        expect(diagnostics.map((diagnostic) => diagnostic.text).join("\n")).toContain(
          placement.hint,
        );
      }
    });
  }
});
