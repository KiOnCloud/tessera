import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  Client,
  type OAuthClientProvider,
  StreamableHTTPClientTransport,
  UnauthorizedError,
} from "@modelcontextprotocol/client";
import { getDefaultEnvironment, StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { expect, type Page, test } from "@playwright/test";
import { approveLogin, createProject, importStrings, open, signedIn } from "./helpers";

const LONG_SCENARIO_MS = 120_000;
const FRESH = "2026-07-28";
const ERAS = [
  {
    name: "Older agent",
    project: "Agents one",
    slug: "agents-one",
    negotiation: { mode: "legacy" },
    version: "2025-11-25",
  },
  {
    name: "Newer agent",
    project: "Agents two",
    slug: "agents-two",
    negotiation: { mode: { pin: FRESH } },
    version: FRESH,
  },
] as const;
const cliBundle = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../packages/cli/dist/tessera.mjs",
);

function expected<Value>() {
  let resolve: (value: Value) => void = () => {};
  const promise = new Promise<Value>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

async function startCallback() {
  const arrived = expected<URLSearchParams>();
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    response.setHeader("content-type", "text/html").end("<h1>Back in the agent</h1>");
    if (url.pathname === "/callback") arrived.resolve(url.searchParams);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    address: `http://127.0.0.1:${port}/callback`,
    arrived: arrived.promise,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

type Kept = {
  client?: Parameters<NonNullable<OAuthClientProvider["saveClientInformation"]>>[0];
  tokens?: Parameters<OAuthClientProvider["saveTokens"]>[0];
  verifier: string;
  consentPage: string;
};

function agentMemory(name: string, callback: string) {
  const kept: Kept = { verifier: "", consentPage: "" };
  const state = crypto.randomUUID();
  const provider: OAuthClientProvider = {
    redirectUrl: callback,
    clientMetadata: { client_name: name, redirect_uris: [callback], application_type: "native" },
    state: () => state,
    clientInformation: () => kept.client,
    saveClientInformation: (client) => {
      kept.client = client;
    },
    tokens: () => kept.tokens,
    saveTokens: (tokens) => {
      kept.tokens = tokens;
    },
    redirectToAuthorization: (url) => {
      kept.consentPage = url.href;
    },
    saveCodeVerifier: (verifier) => {
      kept.verifier = verifier;
    },
    codeVerifier: () => kept.verifier,
    invalidateCredentials: (what) => {
      if (what === "all" || what === "tokens") kept.tokens = undefined;
    },
  };
  return { kept, state, provider };
}

const connectedApps = (page: Page) => page.getByRole("region", { name: "Connected apps" });

for (const { name, project, slug, negotiation, version } of ERAS) {
  test(`an agent that speaks ${version} connects through the browser, works, and stops when it is disconnected`, async ({
    browser,
    baseURL,
  }, testInfo) => {
    test.setTimeout(LONG_SCENARIO_MS);
    const { context, page } = await signedIn(browser, "owner@acme.test");
    await createProject(page, project, "vi");
    await importStrings(page, slug, { "cart.empty": "Your cart is empty" });
    await open(page, `/p/${slug}/settings`);
    const address = new URL((await page.getByTestId("agent-address").textContent()) ?? "");
    expect(address.href).toBe(`${baseURL}/mcp`);

    const callback = await startCallback();
    const { kept, state, provider } = agentMemory(name, callback.address);
    const prepare = () => ({
      client: new Client({ name, version: "1.0.0" }, { versionNegotiation: negotiation }),
      transport: new StreamableHTTPClientTransport(address, { authProvider: provider }),
    });
    const first = prepare();
    await expect(first.client.connect(first.transport)).rejects.toThrow(UnauthorizedError);

    await open(page, kept.consentPage);
    await expect(page.getByRole("heading", { name: `Connect ${name}?` })).toBeVisible();
    await expect(page.getByText("this goes to a program on this computer")).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("consent.png"), fullPage: true });
    await page.getByRole("button", { name: "Approve" }).click();
    await expect(page.getByRole("heading", { name: "Back in the agent" })).toBeVisible();
    const answer = await callback.arrived;
    expect(answer.get("state")).toBe(state);
    await first.transport.finishAuth(answer);

    const { client, transport } = prepare();
    await client.connect(transport);
    expect(client.getNegotiatedProtocolVersion()).toBe(version);
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(
      expect.arrayContaining(["list_projects", "set_translations", "list_notifications"]),
    );
    const call = async (tool: string, args: Record<string, unknown> = {}) => {
      const result = await client.callTool({ name: tool, arguments: { project: slug, ...args } });
      return { failed: result.isError === true, value: result.structuredContent };
    };
    expect(await call("list_strings")).toMatchObject({ value: { keys: [{ key: "cart.empty" }] } });
    await call("set_translations", {
      translations: [{ key: "cart.empty", lang: "vi", text: "Giỏ hàng trống", status: "review" }],
    });
    expect(await call("delete_strings", { strings: [{ key: "cart.empty" }] })).toMatchObject({
      value: { done: false, result: { changed: 1 } },
    });
    expect((await call("get_string", { key: "nothing" })).failed).toBe(true);
    await open(page, `/p/${slug}/strings`);
    await expect(page.getByText("Giỏ hàng trống").first()).toBeVisible();

    await open(page, "/account");
    const row = connectedApps(page).getByRole("row", { name: new RegExp(name) });
    await expect(row).toContainText("read, write, translate");
    await connectedApps(page).screenshot({ path: testInfo.outputPath("connected-apps.png") });
    await row.getByRole("button", { name: `Disconnect ${name}` }).click();
    await expect(row).toHaveCount(0);
    const later = prepare();
    await expect(later.client.connect(later.transport)).rejects.toThrow(UnauthorizedError);

    await client.close();
    callback.close();
    await context.close();
  });
}

test("a person who denies an app gives it nothing", async ({ browser, baseURL }) => {
  const name = "Unwanted agent";
  const callback = await startCallback();
  const { kept, provider } = agentMemory(name, callback.address);
  const transport = new StreamableHTTPClientTransport(new URL(`${baseURL}/mcp`), {
    authProvider: provider,
  });
  const client = new Client({ name, version: "1.0.0" });
  await expect(client.connect(transport)).rejects.toThrow(UnauthorizedError);
  const { context, page } = await signedIn(browser, "owner@acme.test");

  await open(page, kept.consentPage);
  await page.getByRole("button", { name: "Deny" }).click();

  await expect(page.getByRole("heading", { name: "Back in the agent" })).toBeVisible();
  const answer = await callback.arrived;
  expect(answer.get("error")).toBe("access_denied");
  expect(answer.has("code")).toBe(false);
  await open(page, "/account");
  await expect(connectedApps(page)).not.toContainText(name);
  await context.close();
  callback.close();
});

test("pages that give access are never shown inside another site, and refuse what nobody asked for", async ({
  browser,
}) => {
  const { context, page } = await signedIn(browser, "owner@acme.test");
  for (const path of ["/connect?client_id=nobody", "/device"]) {
    const response = await page.goto(path);
    expect(response?.headers()).toMatchObject({
      "x-frame-options": "DENY",
      "content-security-policy": "frame-ancestors 'none'",
    });
  }
  await open(page, "/connect?client_id=nobody&redirect_uri=https://evil.example/");
  await expect(page.getByRole("heading", { name: "This app cannot connect" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
  await context.close();
});

test("a developer logs in once in the terminal, and the command and a local agent work without an API key", async ({
  browser,
  baseURL,
}, testInfo) => {
  test.setTimeout(LONG_SCENARIO_MS);
  const server = baseURL ?? "";
  const home = await mkdtemp(join(tmpdir(), "tessera-home-"));
  const repository = await mkdtemp(join(tmpdir(), "tessera-e2e-"));
  const env = { ...getDefaultEnvironment(), HOME: home };
  const tessera = (args: string[], onOutput: (text: string) => void = () => {}) =>
    new Promise<{ code: number; out: string; err: string }>((resolve) => {
      const running = execFile(
        process.execPath,
        [cliBundle, ...args],
        { cwd: repository, env: Object.assign(Object.create(null), env) },
        (error, out, err) =>
          resolve({ code: typeof error?.code === "number" ? error.code : 0, out, err }),
      );
      let soFar = "";
      running.stdout?.on("data", (text: string) => {
        soFar += text;
        onOutput(soFar);
      });
    });
  const { context, page } = await signedIn(browser, "owner@acme.test");
  await createProject(page, "Terminal", "vi");

  const shown = expected<{ address: string; code: string }>();
  const login = tessera(["login", "--url", server], (out) => {
    const address = /https?:\S+\/device\S*/.exec(out)?.[0];
    const code = /[A-Z]{4}-[A-Z]{4}(?=\. Waiting)/.exec(out)?.[0];
    if (address !== undefined && code !== undefined) shown.resolve({ address, code });
  });
  const { address, code } = await shown.promise;
  await approveLogin(page, address, code);
  expect(await login).toMatchObject({ code: 0, err: "" });

  await writeFile(join(repository, "en.json"), '{\n  "home.title": "Home"\n}\n');
  for (const args of [
    ["init", "--url", server, "--project", "terminal", "--source", "en.json"],
    ["push"],
    ["status"],
    ["inbox"],
  ]) {
    expect(await tessera(args), args[0]).toMatchObject({ code: 0, err: "" });
  }

  const client = new Client({ name: "Local agent", version: "1.0.0" });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [cliBundle, "mcp", "--url", server],
      env,
      cwd: repository,
    }),
  );
  const answer = await client.callTool({
    name: "set_translations",
    arguments: {
      project: "terminal",
      translations: [{ key: "home.title", lang: "vi", text: "Trang chủ", status: "approved" }],
    },
  });
  expect(answer.structuredContent).toMatchObject({ results: [{ ok: true }] });
  await client.close();
  expect(await tessera(["pull"])).toMatchObject({ code: 0 });
  expect(await readFile(join(repository, "vi.json"), "utf8")).toContain("Trang chủ");

  await open(page, "/account");
  await expect(connectedApps(page)).toContainText("(command line)");
  await page.screenshot({ path: testInfo.outputPath("account.png"), fullPage: true });
  expect(await tessera(["logout"])).toMatchObject({ code: 0 });
  await page.reload({ waitUntil: "networkidle" });
  await expect(connectedApps(page)).not.toContainText("tessera on");
  expect((await tessera(["status"])).err).toContain("Run tessera login");

  await context.close();
  await rm(home, { recursive: true });
  await rm(repository, { recursive: true });
});
