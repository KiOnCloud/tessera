import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import { addPublication, open, signedIn } from "./helpers";

const LONG_SCENARIO_MS = 180_000;
const NEEDS_A_PERSON = ["login", "logout", "inbox", "mcp"];
const repositoryRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const cliBundle = join(repositoryRoot, "packages", "cli", "dist", "tessera.mjs");

type Ran = { code: number; out: string; err: string };

function runTessera(cwd: string, args: string[], apiKey: string, stopAt?: RegExp): Promise<Ran> {
  expect(existsSync(cliBundle), "build the CLI first: pnpm --filter @tessera/cli run build").toBe(
    true,
  );
  return new Promise((resolve) => {
    const running = execFile(
      process.execPath,
      [cliBundle, ...args],
      { cwd, env: { ...process.env, TESSERA_API_KEY: apiKey } },
      (error, out, err) =>
        resolve({ code: typeof error?.code === "number" ? error.code : 0, out, err }),
    );
    running.stderr?.on("data", (text: string) => {
      if (stopAt?.test(text)) running.kill();
    });
  });
}

const source = `{
  "cart.empty": "Your cart is empty",
  "cart.total": "Total: {{amount}}",
  "home.greeting": "Hello, {{name}}"
}
`;
const vietnamese = `{
  "cart.empty": "Giỏ hàng trống",
  "cart.total": "Tổng: {{amount}}",
  "home.greeting": "Xin chào, {{name}}"
}
`;
const japanese = `{
  "cart.empty": "カートは空です",
  "cart.total": "合計: {{amount}}",
  "home.greeting": "こんにちは、{{name}}"
}
`;

const keysSection = (page: Page) => page.getByRole("region", { name: "API keys" });

async function createKey(page: Page, name: string, capture?: string): Promise<string> {
  await keysSection(page).getByLabel("Key name").fill(name);
  await keysSection(page).getByRole("button", { name: "Create key" }).click();
  const shown = keysSection(page).getByTestId("new-api-key");
  await expect(shown).toHaveText(/^tsr_[A-Za-z0-9_-]{43}$/);
  const secret = await shown.innerText();
  if (capture !== undefined) await keysSection(page).screenshot({ path: capture, mask: [shown] });
  await keysSection(page).getByRole("button", { name: "I have saved it" }).click();
  await expect(shown).toHaveCount(0);
  return secret;
}

test("a developer creates an API key and syncs a repository with the tessera command", async ({
  browser,
  baseURL,
}, testInfo) => {
  test.setTimeout(LONG_SCENARIO_MS);
  const server = baseURL ?? "";
  const repository = await mkdtemp(join(tmpdir(), "tessera-e2e-"));
  const tessera = (args: string[], apiKey: string) => runTessera(repository, args, apiKey);
  const api = (path: string, apiKey: string, body?: unknown) =>
    fetch(`${server}/api/v1/projects/sync/${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const translate = (apiKey: string, lang: string, text: string, status: string) =>
    api("import", apiKey, { kind: "translation", filename: `${lang}.json`, lang, status, text });

  const developer = await signedIn(browser, "dev@acme.test");
  const page = developer.page;
  await open(page, "/projects/new");
  await page.getByLabel("Project name").fill("Sync");
  await page.getByLabel("Target languages").fill("vi, ja");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page).toHaveURL(/\/p\/sync\/settings$/);
  await expect(keysSection(page)).toContainText("This project has no API keys.");

  const key = await createKey(page, "CI", testInfo.outputPath("api-key-shown-once.png"));
  const row = keysSection(page).getByRole("row", { name: /CI/ });
  await expect(row).toContainText(`${key.slice(0, 12)}…`);
  await expect(row).toContainText("Never");
  await expect(page.locator("body")).not.toContainText(key);

  await keysSection(page).getByLabel("Key name").fill("CI");
  await keysSection(page).getByRole("button", { name: "Create key" }).click();
  await expect(keysSection(page)).toContainText("This project already has an API key named CI.");

  const translator = await signedIn(browser, "linh@acme.test");
  await open(translator.page, "/p/sync/settings");
  await expect(translator.page.getByRole("region", { name: "AI drafts" })).toBeVisible();
  await expect(keysSection(translator.page)).toHaveCount(0);
  await translator.context.close();

  await mkdir(join(repository, "locales"));
  await writeFile(join(repository, "locales", "en.json"), source);
  const init = await tessera(
    ["init", "--url", server, "--project", "sync", "--source", "locales/en.json"],
    "",
  );
  expect(init).toMatchObject({ code: 0, err: "" });
  const config = await readFile(join(repository, "tessera.config.json"), "utf8");
  expect(JSON.parse(config)).toEqual({
    url: server,
    project: "sync",
    format: "json-flat",
    source: "locales/en.json",
    translations: "locales/{lang}.json",
  });

  const noKey = await tessera(["status"], "");
  expect(noKey.code).toBe(1);
  expect(noKey.err).toContain("or set TESSERA_API_KEY");
  const wrongKey = await tessera(["status"], `${key.slice(0, -1)}${key.endsWith("A") ? "B" : "A"}`);
  expect(wrongKey.code).toBe(1);
  expect(wrongKey.err).toContain("This API key is not valid. It may have been revoked.");

  const dryRun = await tessera(["push", "--dry-run"], key);
  expect(dryRun).toMatchObject({ code: 0, err: "" });
  expect(dryRun.out.split(/\r?\n/).filter(Boolean)).toEqual([
    "Dry run: nothing was written to sync.",
    "New keys (3):",
    "  + cart.empty",
    "  + cart.total",
    "  + home.greeting",
    "0 keys are unchanged.",
  ]);
  const before = await tessera(["status"], key);
  expect(before.out).toContain("Sync (sync): 0 keys, source en");

  const pushed = await tessera(["push"], key);
  expect(pushed).toMatchObject({ code: 0, err: "" });
  expect(pushed.out).toContain("Pushed locales/en.json to sync: 3 added, 0 changed, 0 deleted.");
  const again = await tessera(["push"], key);
  expect(again.out).toContain("0 added, 0 changed, 0 deleted.");

  expect((await translate(key, "vi", vietnamese, "approved")).status).toBe(200);
  expect((await translate(key, "ja", japanese, "review")).status).toBe(200);

  const behind = await tessera(["status", "--fail-under", "100"], key);
  expect(behind.code).toBe(1);
  expect(behind.out).toContain("vi  100%  3 approved, 0 in review, 0 missing");
  expect(behind.out).toContain("ja    0%  0 approved, 3 in review, 0 missing");
  expect(behind.err).toContain("ja is 0% approved, under the required 100%.");

  const approvedOnly = await tessera(["pull", "--approved-only"], key);
  expect(approvedOnly).toMatchObject({ code: 0, err: "" });
  expect(await readFile(join(repository, "locales", "vi.json"), "utf8")).toBe(vietnamese);
  expect(await readFile(join(repository, "locales", "ja.json"), "utf8")).toBe("{}\n");

  const pulled = await tessera(["pull"], key);
  expect(pulled.out).toContain("unchanged  locales/vi.json");
  expect(pulled.out).toContain("updated    locales/ja.json");
  expect(await readFile(join(repository, "locales", "ja.json"), "utf8")).toBe(japanese);
  expect(await readFile(join(repository, "locales", "en.json"), "utf8")).toBe(source);

  const retitled = vietnamese.replace("Tổng: {{amount}}", "Tổng cộng: {{amount}}");
  expect((await translate(key, "vi", retitled, "approved")).status).toBe(200);
  expect((await translate(key, "ja", japanese, "approved")).status).toBe(200);
  const second = await tessera(["pull", "--approved-only"], key);
  expect(second.out).toContain("updated    locales/vi.json");
  expect(second.out).toContain("unchanged  locales/ja.json");
  const pulledLines = (await readFile(join(repository, "locales", "vi.json"), "utf8")).split("\n");
  const changedLines = pulledLines.filter((line, index) => line !== vietnamese.split("\n")[index]);
  expect(changedLines).toEqual(['  "cart.total": "Tổng cộng: {{amount}}",']);

  const complete = await tessera(["status", "--fail-under", "100"], key);
  expect(complete).toMatchObject({ code: 0, err: "" });

  expect((await api("status", "")).status).toBe(401);
  const otherProject = await fetch(`${server}/api/v1/projects/demo/status`, {
    headers: { authorization: `Bearer ${key}` },
  });
  const refusal = { error: "This API key belongs to another project." };
  expect(otherProject.status).toBe(403);
  expect(await otherProject.json()).toEqual(refusal);
  const unknownProject = await fetch(`${server}/api/v1/projects/no-such-project/status`, {
    headers: { authorization: `Bearer ${key}` },
  });
  expect(unknownProject.status).toBe(403);
  expect(await unknownProject.json()).toEqual(refusal);

  const burst = await createKey(page, "Burst");
  let limited: Response | null = null;
  for (let sent = 0; sent < 260 && limited === null; sent += 1) {
    const answer = await api("status", burst);
    if (answer.status === 429) limited = answer;
    else expect(answer.status).toBe(200);
  }
  expect(limited?.status).toBe(429);
  expect(Number(limited?.headers.get("retry-after"))).toBeGreaterThan(0);
  expect(Number(limited?.headers.get("retry-after"))).toBeLessThanOrEqual(60);
  expect(await limited?.text()).toMatch(/^\{"error":"Too many requests with this API key\./);
  const throttled = await runTessera(repository, ["status"], burst, /Trying again/);
  expect(throttled.err).toMatch(/^Too many requests\. Trying again in \d+ seconds\.\n$/);
  expect(throttled.out).toBe("");
  expect((await api("status", key)).status).toBe(200);

  await page.reload({ waitUntil: "networkidle" });
  await expect(row).not.toContainText("Never");
  await keysSection(page).screenshot({ path: testInfo.outputPath("api-keys.png") });
  await keysSection(page).getByRole("button", { name: "Revoke CI" }).click();
  await expect(row).toHaveCount(0);
  const revoked = await tessera(["status"], key);
  expect(revoked.code).toBe(1);
  expect(revoked.err).toContain("This API key is not valid. It may have been revoked.");
  expect((await api("status", key)).status).toBe(401);

  await developer.context.close();
  await rm(repository, { recursive: true, force: true });
});

test("every tessera command in docs/cli.md runs against the server", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(LONG_SCENARIO_MS);
  const server = baseURL ?? "";
  const every = (await readFile(join(repositoryRoot, "docs", "cli.md"), "utf8"))
    .split(/\r?\n/)
    .filter((line) => line.startsWith("npx tessera "))
    .map((line) => line.replace("http://localhost:3000", server));
  const needsPerson = (line: string) => NEEDS_A_PERSON.some((name) => line.includes(` ${name}`));
  expect(every.filter(needsPerson)).toHaveLength(NEEDS_A_PERSON.length);
  const documented = every.filter((line) => !needsPerson(line));
  expect(documented.join("\n")).not.toMatch(/["'$`\\]/);
  for (const command of [
    "init",
    "push",
    "pull",
    "status",
    "check",
    "comments",
    "shot",
    "publish",
    "memory",
  ]) {
    expect(documented.some((line) => line.startsWith(`npx tessera ${command}`))).toBe(true);
  }
  expect(documented.filter((line) => line.includes("--url ")).join("\n")).toContain(server);

  const developer = await signedIn(browser, "dev@acme.test");
  await open(developer.page, "/projects/new");
  await developer.page.getByLabel("Project name").fill("My app");
  await developer.page.getByLabel("Target languages").fill("vi");
  await developer.page.getByRole("button", { name: "Create project" }).click();
  await expect(developer.page).toHaveURL(/\/p\/my-app\/settings$/);
  const key = await createKey(developer.page, "Docs");
  const picture = await developer.page.screenshot();
  await addPublication(developer.page, "my-app", "Web app");
  await developer.context.close();

  const repository = await mkdtemp(join(tmpdir(), "tessera-docs-"));
  await writeFile(join(repository, "cart.png"), picture);
  await mkdir(join(repository, "locales"));
  await writeFile(join(repository, "locales", "en.json"), source);
  for (const line of documented) {
    const args = line.split(/\s+/).slice(2);
    const ran = await runTessera(repository, args, key);
    const allowed = args.includes("--fail-under") ? [0, 1] : [0];
    expect(allowed, `${line}\n${ran.out}\n${ran.err}`).toContain(ran.code);
  }
  expect(await readFile(join(repository, "locales", "vi.json"), "utf8")).toBe("{}\n");
  await rm(repository, { recursive: true, force: true });
});
