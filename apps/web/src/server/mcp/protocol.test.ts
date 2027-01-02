import { describe, expect, test } from "vitest";
import { answerMcp, type Desk, MOST_IN_A_BATCH, messagesIn, PROTOCOL_VERSIONS } from "./protocol";

const NEW = "2026-07-28";
const VERSION = "io.modelcontextprotocol/protocolVersion";
const CAPABILITIES = "io.modelcontextprotocol/clientCapabilities";
const serverInfo = {
  name: "tessera",
  title: "Tessera",
  version: "1",
  websiteUrl: "https://t.example",
};

const desk: Desk = {
  serverInfo,
  instructions: "Be kind.",
  tools: [{ name: "say" }],
  call: async (name, given) => {
    if (name === "break") throw new Error("the secret of the database");
    return name === "say" ? { content: [{ type: "text", text: JSON.stringify(given) }] } : null;
  },
};

async function answer(body: unknown, headers: Record<string, string> = {}) {
  const response = await answerMcp(desk, body, new Headers(headers));
  const text = await response.text();
  return { status: response.status, body: text === "" ? null : JSON.parse(text) };
}

const old = (method: string, params?: object, id: unknown = 1) => ({
  jsonrpc: "2.0",
  id,
  method,
  ...(params === undefined ? {} : { params }),
});
const fresh = (method: string, params: object = {}, meta: object = {}) => ({
  ...old(method, { ...params, _meta: { [VERSION]: NEW, [CAPABILITIES]: {}, ...meta } }),
});
const sent = (method: string, more: Record<string, string> = {}) => ({
  "mcp-protocol-version": NEW,
  "mcp-method": method,
  ...more,
});

describe("clients that open with a handshake", () => {
  test.each(["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"])(
    "%s is spoken as the client asks",
    async (protocolVersion) => {
      const { status, body } = await answer(old("initialize", { protocolVersion }));
      expect(status).toBe(200);
      expect(body).toEqual({
        jsonrpc: "2.0",
        id: 1,
        result: {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo,
          instructions: "Be kind.",
        },
      });
    },
  );

  test("a version nobody knows is answered with the latest one that has a handshake", async () => {
    const { body } = await answer(old("initialize", { protocolVersion: "1999-01-01" }));
    expect(body.result.protocolVersion).toBe("2025-11-25");
  });

  test("lists and calls the tools, and keeps the id as it came", async () => {
    const headers = { "mcp-protocol-version": "2025-06-18" };
    expect((await answer(old("tools/list", undefined, "a"), headers)).body).toEqual({
      jsonrpc: "2.0",
      id: "a",
      result: { tools: [{ name: "say" }] },
    });
    const call = old("tools/call", { name: "say", arguments: { a: 1 } }, 0);
    expect((await answer(call, headers)).body).toEqual({
      jsonrpc: "2.0",
      id: 0,
      result: { content: [{ type: "text", text: '{"a":1}' }] },
    });
    expect((await answer(old("ping"), headers)).body.result).toEqual({});
  });

  test("a notification gets 202 and no body", async () => {
    const notification = { jsonrpc: "2.0", method: "notifications/initialized" };
    expect(await answer(notification)).toEqual({ status: 202, body: null });
  });

  test("an unknown method, an unknown tool and a broken message say what is wrong", async () => {
    const codeOf = async (message: unknown) => (await answer(message)).body.error.code;
    expect(await codeOf(old("resources/list"))).toBe(-32601);
    expect(await codeOf(old("tools/call", { name: "nothing" }))).toBe(-32602);
    expect(await codeOf(old("tools/call"))).toBe(-32602);
    expect(await codeOf({ id: 1, method: "ping" })).toBe(-32600);
    expect(await codeOf({ jsonrpc: "2.0", id: {}, method: "ping" })).toBe(-32600);
    expect(await codeOf(null)).toBe(-32600);
  });

  test("a failure of the server tells nothing about its insides", async () => {
    const { body } = await answer(old("tools/call", { name: "break" }));
    expect(body.error).toEqual({ code: -32603, message: "Something went wrong on the server." });
  });
});

describe("several messages at once", () => {
  const headers = { "mcp-protocol-version": "2025-03-26" };
  const pings = (count: number) => Array.from({ length: count }, (_, id) => old("ping", {}, id));

  test("are answered together in the one version that has them", async () => {
    const note = { jsonrpc: "2.0", method: "notifications/initialized" };
    const { body } = await answer([...pings(2), note], headers);
    expect(body.map(({ id }: { id: number }) => id)).toEqual([0, 1]);
    expect(await answer([note], headers)).toEqual({ status: 202, body: null });
  });

  test("are refused in every other version, when there are none and when there are too many", async () => {
    expect((await answer(pings(2), { "mcp-protocol-version": "2025-06-18" })).status).toBe(400);
    expect((await answer([], headers)).status).toBe(400);
    expect((await answer(pings(MOST_IN_A_BATCH + 1), headers)).status).toBe(400);
  });

  test("each count against the limit of requests", () => {
    expect(messagesIn(old("ping"))).toBe(1);
    expect(messagesIn([])).toBe(1);
    expect(messagesIn(pings(7))).toBe(7);
    expect(messagesIn(pings(500))).toBe(MOST_IN_A_BATCH);
  });
});

describe("clients that name the version in every request", () => {
  test("discover what the server speaks", async () => {
    const { status, body } = await answer(fresh("server/discover"), sent("server/discover"));
    expect(status).toBe(200);
    expect(body.result).toEqual({
      resultType: "complete",
      supportedVersions: PROTOCOL_VERSIONS,
      capabilities: { tools: { listChanged: false } },
      instructions: "Be kind.",
      ttlMs: 3_600_000,
      cacheScope: "public",
      _meta: { "io.modelcontextprotocol/serverInfo": serverInfo },
    });
  });

  test("may keep the list of tools for themselves", async () => {
    const { body } = await answer(fresh("tools/list"), sent("tools/list"));
    expect(body.result).toMatchObject({
      resultType: "complete",
      tools: [{ name: "say" }],
      ttlMs: 300_000,
      cacheScope: "private",
    });
  });

  test("call a tool whose name stands in the header too, encoded when it has to be", async () => {
    const call = fresh("tools/call", { name: "say", arguments: {} });
    const plain = await answer(call, sent("tools/call", { "mcp-name": "say" }));
    const encoded = await answer(
      call,
      sent("tools/call", { "mcp-name": `=?base64?${btoa("say")}?=` }),
    );
    expect(plain.body.result).toMatchObject({ resultType: "complete" });
    expect(encoded).toEqual(plain);
  });

  test.each([
    ["no header for the method", fresh("tools/list"), { "mcp-protocol-version": NEW }],
    ["another method", fresh("tools/list"), sent("tools/call")],
    [
      "another tool",
      fresh("tools/call", { name: "say" }),
      sent("tools/call", { "mcp-name": "other" }),
    ],
    [
      "a name that cannot be decoded",
      fresh("tools/call", { name: "say" }),
      sent("tools/call", { "mcp-name": "=?base64?/w==?=" }),
    ],
    [
      "another version",
      fresh("tools/list"),
      { ...sent("tools/list"), "mcp-protocol-version": "2025-11-25" },
    ],
    ["no version in the body", old("tools/list"), sent("tools/list")],
  ])("are refused when header and body differ: %s", async (_why, body, headers) => {
    const refused = await answer(body, headers);
    expect(refused.status).toBe(400);
    expect(refused.body.error.code).toBe(-32020);
  });

  test("hear which versions there are when they name another", async () => {
    const asked = fresh("tools/list", {}, { [VERSION]: "2030-01-01" });
    const headers = { ...sent("tools/list"), "mcp-protocol-version": "2030-01-01" };
    const { status, body } = await answer(asked, headers);
    expect(status).toBe(400);
    expect(body).toMatchObject({
      id: 1,
      error: { code: -32022, data: { supported: PROTOCOL_VERSIONS, requested: "2030-01-01" } },
    });
  });

  test("get 404 for an unknown method, and 400 when they do not say what they can do", async () => {
    const unknown = await answer(fresh("prompts/list"), sent("prompts/list"));
    expect([unknown.status, unknown.body.error.code]).toEqual([404, -32601]);
    const silent = await answer(
      fresh("tools/list", {}, { [CAPABILITIES]: undefined }),
      sent("tools/list"),
    );
    expect([silent.status, silent.body.error.code]).toEqual([400, -32602]);
  });
});
