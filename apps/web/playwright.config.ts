import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { CLAUDE_STUB_KEY, CLAUDE_STUB_PORT, MONTHLY_LIMIT } from "./e2e/claude-stub";
import { OPTIONAL_PORT, OPTIONAL_URL, secondReaderSettings } from "./e2e/optional-features";
import {
  MAIL_STUB_PORT,
  PROVIDERS_STUB_PORT,
  SIGN_IN_PORT,
  SIGN_IN_URL,
} from "./e2e/sign-in-stubs";
import { RECEIVER_HOST } from "./e2e/webhook-receiver";
import { STAND_IN_CLIENT } from "./test/stand-in-providers";

const onWorkers = process.env.E2E_TARGET === "workers";
const port = Number(process.env.E2E_PORT ?? (onWorkers ? 3200 : 3100));
const deployedUrl = process.env.E2E_BASE_URL?.replace(/\/+$/, "");
const baseURL = deployedUrl ?? `http://localhost:${port}`;
const inCi = Boolean(process.env.CI);

const filesFolder = mkdtempSync(join(tmpdir(), "tessera-e2e-"));

const nodeServer = {
  command: "node .output/server/index.mjs",
  env: {
    PORT: String(port),
    APP_URL: baseURL,
    DATABASE_URL: ":memory:",
    STORAGE_DIR: filesFolder,
    BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
    SIGNUP_MODE: "invite",
    ANTHROPIC_API_KEY: CLAUDE_STUB_KEY,
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${CLAUDE_STUB_PORT}`,
    AI_MONTHLY_CELL_LIMIT: String(MONTHLY_LIMIT),
    WEBHOOK_PRIVATE_HOSTS: RECEIVER_HOST,
  },
};
const signInServer = {
  command: nodeServer.command,
  env: {
    PORT: String(SIGN_IN_PORT),
    APP_URL: SIGN_IN_URL,
    DATABASE_URL: ":memory:",
    STORAGE_DIR: mkdtempSync(join(tmpdir(), "tessera-e2e-")),
    BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
    SIGNUP_MODE: "invite",
    MAIL_FROM: "Tessera <tessera@tessera.test>",
    SMTP_URL: `smtp://127.0.0.1:${MAIL_STUB_PORT}`,
    GOOGLE_CLIENT_ID: STAND_IN_CLIENT.clientId,
    GOOGLE_CLIENT_SECRET: STAND_IN_CLIENT.clientSecret,
    GITHUB_CLIENT_ID: STAND_IN_CLIENT.clientId,
    GITHUB_CLIENT_SECRET: STAND_IN_CLIENT.clientSecret,
    PROVIDERS_URL: `http://127.0.0.1:${PROVIDERS_STUB_PORT}`,
  },
};
const optionalServer = {
  command: nodeServer.command,
  env: {
    PORT: String(OPTIONAL_PORT),
    APP_URL: OPTIONAL_URL,
    DATABASE_URL: ":memory:",
    STORAGE_DIR: mkdtempSync(join(tmpdir(), "tessera-e2e-")),
    BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
    SIGNUP_MODE: "invite",
    ANTHROPIC_API_KEY: nodeServer.env.ANTHROPIC_API_KEY,
    ANTHROPIC_BASE_URL: nodeServer.env.ANTHROPIC_BASE_URL,
    ...secondReaderSettings,
  },
};
const withOwnServers = deployedUrl === undefined && !onWorkers;
const workersServer = {
  command: `vite preview --port ${port} --strictPort`,
  env: {
    TARGET: "workers",
    CLOUDFLARE_INCLUDE_PROCESS_ENV: "true",
    BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
    WEBHOOK_PRIVATE_HOSTS: RECEIVER_HOST,
  },
};

export default defineConfig({
  testDir: "./e2e",
  outputDir: "./e2e-results",
  workers: 1,
  forbidOnly: inCi,
  retries: 0,
  reporter: inCi ? [["list"], ["html", { open: "never" }]] : [["list"]],
  use: { baseURL, trace: "retain-on-failure" },
  projects: [
    ...(withOwnServers
      ? [
          {
            name: "sign-in",
            testMatch: "sign-in.spec.ts",
            use: { ...devices["Desktop Chrome"], baseURL: SIGN_IN_URL },
          },
          {
            name: "status",
            testMatch: "status.spec.ts",
            use: { ...devices["Desktop Chrome"] },
          },
          {
            name: "public-pages",
            testMatch: "public-pages.spec.ts",
            use: { ...devices["Desktop Chrome"] },
          },
          {
            name: "guide-emails",
            testMatch: "guide-emails.spec.ts",
            use: { ...devices["Desktop Chrome"] },
          },
          {
            name: "billing",
            testMatch: "billing.spec.ts",
            use: { ...devices["Desktop Chrome"] },
          },
          {
            name: "second-look",
            testMatch: "second-look.spec.ts",
            use: { ...devices["Desktop Chrome"], baseURL: OPTIONAL_URL },
          },
        ]
      : []),
    { name: "team", testMatch: "team.spec.ts", use: { ...devices["Desktop Chrome"] } },
    {
      name: "project",
      testMatch: "project.spec.ts",
      dependencies: ["team"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "bulk",
      testMatch: "bulk.spec.ts",
      dependencies: ["project"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "memory",
      testMatch: "memory.spec.ts",
      dependencies: ["project"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "formats",
      testMatch: "formats.spec.ts",
      dependencies: ["project"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "namespaces",
      testMatch: "namespaces.spec.ts",
      dependencies: ["project"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "deletion",
      testMatch: "deletion.spec.ts",
      dependencies: ["project"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "permissions",
      testMatch: "permissions.spec.ts",
      dependencies: ["project"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "comments",
      testMatch: "comments.spec.ts",
      dependencies: ["permissions"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "api",
      testMatch: "api.spec.ts",
      dependencies: ["project"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "webhooks",
      testMatch: "webhooks.spec.ts",
      dependencies: ["project"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "agents",
      testMatch: "agents.spec.ts",
      dependencies: ["project"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "screenshots",
      testMatch: "screenshots.spec.ts",
      dependencies: ["project"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "publishing",
      testMatch: "publishing.spec.ts",
      dependencies: ["project"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "on-page",
      testMatch: "on-page.spec.ts",
      dependencies: ["project"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "automatic",
      testMatch: "automatic.spec.ts",
      dependencies: ["project"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "interface-language",
      testMatch: "interface-language.spec.ts",
      dependencies: ["project"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "checks",
      testMatch: "checks.spec.ts",
      dependencies: ["project"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "glossary",
      testMatch: "glossary.spec.ts",
      dependencies: ["project"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "files",
      testMatch: "files.spec.ts",
      dependencies: ["glossary"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "strings",
      testMatch: "strings.spec.ts",
      dependencies: ["files"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "ai",
      testMatch: "ai.spec.ts",
      dependencies: ["strings"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "cli",
      testMatch: "cli.spec.ts",
      dependencies: ["ai"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "appearance",
      testMatch: "appearance.spec.ts",
      dependencies: ["cli"],
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  ...(deployedUrl === undefined
    ? {
        webServer: [
          {
            ...(onWorkers ? workersServer : nodeServer),
            url: `${baseURL}/api/health`,
            reuseExistingServer: false,
          },
          ...(withOwnServers
            ? [
                { ...signInServer, url: `${SIGN_IN_URL}/api/health`, reuseExistingServer: false },
                {
                  ...optionalServer,
                  url: `${OPTIONAL_URL}/api/health`,
                  reuseExistingServer: false,
                },
              ]
            : []),
        ],
      }
    : {}),
});
