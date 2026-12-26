import { randomBytes } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";

const onWorkers = process.env.E2E_TARGET === "workers";
const port = onWorkers ? 3200 : 3100;
const baseURL = `http://localhost:${port}`;
const inCi = Boolean(process.env.CI);

const nodeServer = {
  command: "node .output/server/index.mjs",
  env: {
    PORT: String(port),
    APP_URL: baseURL,
    DATABASE_URL: ":memory:",
    BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
    SIGNUP_MODE: "invite",
  },
};
const workersServer = {
  command: `vite preview --port ${port} --strictPort`,
  env: { TARGET: "workers" },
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
    { name: "team", testMatch: "team.spec.ts", use: { ...devices["Desktop Chrome"] } },
    {
      name: "project",
      testMatch: "project.spec.ts",
      dependencies: ["team"],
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
  ],
  webServer: {
    ...(onWorkers ? workersServer : nodeServer),
    url: `${baseURL}/api/health`,
    reuseExistingServer: false,
  },
});
