import { afterEach, beforeEach, expect, test } from "vitest";
import { type StandIn, startStandIn } from "../../test/stand-in-server";
import { makeWorkspace, type Workspace } from "../../test/workspace";

const NEW = "2026-07-28";
const META = { "io.modelcontextprotocol/protocolVersion": NEW };
let server: StandIn;
let workspace: Workspace;

beforeEach(async () => {
  server = await startStandIn();
  workspace = await makeWorkspace();
});

afterEach(async () => {
  await server.close();
  await workspace.remove();
});

type Message = { id?: unknown; method?: string; params?: { name?: string } };
const answerTo = (message: unknown, result: object = {}) => ({
  jsonrpc: "2.0",
  id: (message as Message).id,
  result,
});

async function speak(
  messages: readonly (object | string)[],
  sleep?: (ms: number) => Promise<void>,
) {
  async function* lines() {
    for (const message of messages) {
      yield typeof message === "string" ? message : JSON.stringify(message);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }
  const env = { TESSERA_API_KEY: server.key };
  const { code, out, err } = await workspace.tessera(
    ["mcp", "--url", server.url],
    env,
    sleep,
    lines(),
  );
  const replies = out === "" ? [] : out.split("\n").map((line) => JSON.parse(line) as Message);
  return { code, replies, err };
}

const request = (id: number, method: string, params?: object) => ({
  jsonrpc: "2.0",
  id,
  method,
  ...(params === undefined ? {} : { params }),
});

test("passes each message on with the key, and the agreed version after the handshake", async () => {
  const seen: (string | undefined)[] = [];
  server.answerAgent = (body, headers) => {
    seen.push(headers["mcp-protocol-version"] as string | undefined);
    const { id } = body as Message;
    if (id === undefined) return { status: 202 };
    return { body: answerTo(body, id === 1 ? { protocolVersion: "2025-06-18" } : { tools: [] }) };
  };

  const { code, replies } = await speak([
    request(1, "initialize", { protocolVersion: "2025-06-18" }),
    { jsonrpc: "2.0", method: "notifications/initialized" },
    "",
    request(2, "tools/list"),
  ]);

  expect(code).toBe(0);
  expect(replies).toEqual([
    { jsonrpc: "2.0", id: 1, result: { protocolVersion: "2025-06-18" } },
    { jsonrpc: "2.0", id: 2, result: { tools: [] } },
  ]);
  expect(seen).toEqual([undefined, "2025-06-18", "2025-06-18"]);
  expect(
    server.requests.every(({ authorization }) => authorization === `Bearer ${server.key}`),
  ).toBe(true);
});

test("a client that names the version in each request gets it into the headers, with a name that is not plain encoded", async () => {
  const seen: unknown[] = [];
  server.answerAgent = (body, headers) => {
    const { "mcp-protocol-version": version, "mcp-method": method, "mcp-name": name } = headers;
    seen.push({ version, method, name });
    return { body: answerTo(body) };
  };

  await speak([
    request(1, "tools/call", { name: "get_string", _meta: META }),
    request(2, "tools/call", { name: "giỏ", _meta: META }),
    request(3, "tools/list", { _meta: META }),
  ]);

  expect(seen).toEqual([
    { version: NEW, method: "tools/call", name: "get_string" },
    {
      version: NEW,
      method: "tools/call",
      name: `=?base64?${Buffer.from("giỏ").toString("base64")}?=`,
    },
    { version: NEW, method: "tools/list", name: undefined },
  ]);
});

test("every request gets one answer, also when the server sends none", async () => {
  server.answerAgent = (body) => {
    const { method } = body as Message;
    if (method === "a") return { status: 401, body: { error: "This API key is not valid." } };
    if (method === "b") return { status: 502 };
    return { status: 400, body: { jsonrpc: "2.0", id: 3, error: { code: -32022, message: "no" } } };
  };

  const { replies, err } = await speak([
    request(1, "a"),
    request(2, "b"),
    request(3, "c", { _meta: META }),
    "{",
  ]);

  const byId = (id: number | null) => replies.filter((reply) => reply.id === id);
  expect(byId(1)).toMatchObject([
    { error: { code: -32603, message: "This API key is not valid." } },
  ]);
  expect(byId(2)).toMatchObject([{ error: { message: `${server.url} answered 502.` } }]);
  expect(byId(3)).toMatchObject([{ error: { code: -32022 } }]);
  expect(byId(null)).toMatchObject([{ error: { code: -32700 } }]);
  expect(err).toContain("[tessera mcp] This API key is not valid.");
  expect(err).not.toContain(server.key);
});

test("waits when there are too many requests, and then sends again", async () => {
  let left = 1;
  server.answerAgent = (body) =>
    left-- > 0
      ? { status: 429, body: { error: "Too many" }, headers: { "retry-after": "7" } }
      : { body: answerTo(body) };
  const waits: number[] = [];

  const { replies } = await speak([request(1, "tools/list")], async (milliseconds) => {
    waits.push(milliseconds);
  });

  expect(waits).toEqual([7000]);
  expect(replies).toEqual([answerTo({ id: 1 })]);
});

test("a request that is cancelled is not answered", async () => {
  server.answerAgent = () => ({
    status: 429,
    body: { error: "Too many" },
    headers: { "retry-after": "7" },
  });
  const { replies } = await speak(
    [
      request(1, "tools/call", { name: "x" }),
      { jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 1 } },
    ],
    () => new Promise((resolve) => setTimeout(resolve, 50)),
  );

  expect(replies).toEqual([]);
});

test("a server that cannot be reached is an error for each request", async () => {
  await server.close();

  const { replies } = await speak([request(1, "tools/list")]);

  expect(replies).toMatchObject([
    { id: 1, error: { message: `Could not reach ${server.url} (no connection).` } },
  ]);
  server = await startStandIn();
});
