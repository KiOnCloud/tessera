import { type ChildProcess, execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { expect, type Page, test } from "@playwright/test";
import { type OwnServer, startOwnServer } from "./own-server";

const APP_PORT = Number(process.env.E2E_PORT ?? 3100) + 99;
const STATUS_PORT = APP_PORT - 11;
const STATUS_URL = `http://localhost:${STATUS_PORT}`;
const MINUTE = 60_000;
const statusFolder = fileURLToPath(new URL("../../status", import.meta.url));
const wrangler = join(statusFolder, "node_modules/wrangler/bin/wrangler.js");

let app: OwnServer | undefined;
let worker: ChildProcess | undefined;
let state = "";

async function startStatusWorker(): Promise<void> {
  state = await mkdtemp(join(tmpdir(), "tessera-status-"));
  const settings = { cwd: statusFolder };
  await promisify(execFile)(
    process.execPath,
    [wrangler, "d1", "migrations", "apply", "DB", "--local", "--persist-to", state],
    settings,
  );
  worker = spawn(
    process.execPath,
    [
      wrangler,
      "dev",
      "--local",
      "--port",
      String(STATUS_PORT),
      "--persist-to",
      state,
      "--var",
      `TARGET:http://localhost:${APP_PORT}`,
      "--var",
      "CONTACT:help@tessera.test",
    ],
    { cwd: statusFolder, stdio: "ignore" },
  );
  await expect
    .poll(
      () =>
        fetch(`${STATUS_URL}/status.json`).then(
          ({ status }) => status,
          () => 0,
        ),
      {
        timeout: 60_000,
      },
    )
    .toBe(200);
}

test.afterAll(async () => {
  if (worker !== undefined && worker.exitCode === null) {
    const ended = once(worker, "exit");
    worker.kill("SIGTERM");
    await ended;
  }
  await app?.stop();
  if (state !== "") await rm(state, { recursive: true, force: true });
});

const checkAt = async (time: number) => {
  const answer = await fetch(`${STATUS_URL}/cdn-cgi/handler/scheduled?cron=*+*+*+*+*&time=${time}`);
  expect(answer.status).toBe(200);
};
const headline = (page: Page) => page.getByRole("heading", { level: 1 });
const isWiderThanScreen = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

test("the status page watches the app from outside and stays up while the app is down", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  app = await startOwnServer(APP_PORT, { STATUS_URL });
  await startStatusWorker();

  await page.goto(`http://localhost:${APP_PORT}/sign-in`);
  await page.getByRole("link", { name: "Status" }).click();
  await expect(headline(page)).toHaveText("No checks yet");

  const now = Date.now();
  await checkAt(now - 3 * MINUTE);
  await page.goto(STATUS_URL);
  await expect(headline(page)).toHaveText("All good");
  await page.getByRole("link", { name: "Tiếng Việt" }).click();
  await expect(headline(page)).toHaveText("Mọi thứ đều ổn");

  await app.restart(async () => {
    await checkAt(now - 2 * MINUTE);
    await page.goto(STATUS_URL);
    await expect(headline(page)).toHaveText("Everything is down");
    await expect(page.getByText("Database: down for 1 minute so far")).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("down.png") });
  });
  await checkAt(now - MINUTE);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(STATUS_URL, { waitUntil: "networkidle" });
      await expect(headline(page)).toHaveText("All good");
      await expect(page.getByText("Database: down for 1 minute", { exact: true })).toBeVisible();
      expect(await isWiderThanScreen(page)).toBe(false);
      await page.screenshot({ path: testInfo.outputPath(`${colorScheme}-${width}.png`) });
    }
  }
  const answer = await page.request.get(`${STATUS_URL}/status.json`);
  const facts = await answer.json();
  expect(facts.status).toBe("good");
  expect(facts.outages).toHaveLength(3);
  expect(problems).toEqual([]);
});
