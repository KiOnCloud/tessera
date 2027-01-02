const HANDSHAKE_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"] as const;
const REQUEST_VERSIONS = ["2026-07-28"] as const;
const BATCH_VERSION = "2025-03-26";
export const PROTOCOL_VERSIONS: readonly string[] = [...REQUEST_VERSIONS, ...HANDSHAKE_VERSIONS];
export const MOST_IN_A_BATCH = 20;

const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const INTERNAL_ERROR = -32603;
const HEADER_MISMATCH = -32020;
const UNSUPPORTED_VERSION = -32022;

const VERSION_FIELD = "io.modelcontextprotocol/protocolVersion";
const CAPABILITIES_FIELD = "io.modelcontextprotocol/clientCapabilities";
const SERVER_FIELD = "io.modelcontextprotocol/serverInfo";

const TOOLS_TTL_MS = 5 * 60_000;
const DISCOVER_TTL_MS = 60 * 60_000;
const CAPABILITIES = { tools: { listChanged: false } };

type Id = string | number;
type Fields = Readonly<Record<string, unknown>>;
type Reply = { jsonrpc: "2.0"; id: Id | null } & (
  | { result: unknown }
  | { error: { code: number; message: string; data?: unknown } }
);

export type ToolAnswer = {
  content: ({ type: "text"; text: string } | { type: "image"; data: string; mimeType: string })[];
  structuredContent?: unknown;
  isError?: boolean;
};

export type Desk = {
  serverInfo: { name: string; title: string; version: string; websiteUrl: string };
  instructions: string;
  tools: readonly Fields[];
  call: (name: string, given: unknown) => Promise<ToolAnswer | null>;
};

class RpcFailure extends Error {
  readonly code: number;

  constructor(code: number, message: string) {
    super(message);
    this.name = "RpcFailure";
    this.code = code;
  }
}

const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const fieldsOf = (value: unknown): Fields => (isFields(value) ? value : {});

const idOf = (message: unknown): Id | null => {
  const { id } = fieldsOf(message);
  return typeof id === "string" || typeof id === "number" ? id : null;
};

const failed = (id: Id | null, code: number, message: string, data?: unknown): Reply => ({
  jsonrpc: "2.0",
  id,
  error: { code, message, ...(data === undefined ? {} : { data }) },
});

const refuse = (status: number, reply: Reply) => Response.json(reply, { status });

function asReply(id: Id, error: unknown): Reply {
  if (error instanceof RpcFailure) return failed(id, error.code, error.message);
  console.error("request failed", error instanceof Error ? error.name : "unknown");
  return failed(id, INTERNAL_ERROR, "Something went wrong on the server.");
}

async function callTool(desk: Desk, params: Fields): Promise<ToolAnswer> {
  const { name } = params;
  if (typeof name !== "string") throw new RpcFailure(INVALID_PARAMS, "params.name must be text");
  const answer = await desk.call(name, params.arguments ?? {});
  if (answer === null) throw new RpcFailure(INVALID_PARAMS, `Unknown tool: ${name}`);
  return answer;
}

async function resultAfterHandshake(desk: Desk, method: string, params: Fields): Promise<unknown> {
  switch (method) {
    case "initialize": {
      const asked = HANDSHAKE_VERSIONS.find((version) => version === params.protocolVersion);
      return {
        protocolVersion: asked ?? HANDSHAKE_VERSIONS[0],
        capabilities: CAPABILITIES,
        serverInfo: desk.serverInfo,
        instructions: desk.instructions,
      };
    }
    case "ping":
      return {};
    case "tools/list":
      return { tools: desk.tools };
    case "tools/call":
      return callTool(desk, params);
    default:
      throw new RpcFailure(METHOD_NOT_FOUND, `Method not found: ${method}`);
  }
}

async function answerOne(desk: Desk, message: unknown): Promise<Reply | null> {
  const id = idOf(message);
  if (!isFields(message) || message.jsonrpc !== "2.0") {
    return failed(id, INVALID_REQUEST, "Send one JSON-RPC 2.0 object");
  }
  if (message.method === undefined || message.id === undefined) return null;
  if (typeof message.method !== "string" || id === null) {
    return failed(id, INVALID_REQUEST, "method must be text, and id text or a number");
  }
  try {
    const result = await resultAfterHandshake(desk, message.method, fieldsOf(message.params));
    return { jsonrpc: "2.0", id, result };
  } catch (error) {
    return asReply(id, error);
  }
}

const ENCODED = /^=\?base64\?([A-Za-z0-9+/=]*)\?=$/;

function headerText(value: string): string | null {
  const encoded = ENCODED.exec(value)?.[1];
  if (encoded === undefined) return value;
  try {
    const bytes = Uint8Array.from(atob(encoded), (letter) => letter.charCodeAt(0));
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

function mismatchOf(headers: Headers, method: string, params: Fields, meta: Fields): string | null {
  const repeated: [string, unknown][] = [
    ["MCP-Protocol-Version", meta[VERSION_FIELD]],
    ["Mcp-Method", method],
    ...(method === "tools/call" ? [["Mcp-Name", params.name] as [string, unknown]] : []),
  ];
  for (const [name, inBody] of repeated) {
    const sent = headers.get(name);
    if (sent === null) return `The header ${name} is missing`;
    if (headerText(sent) !== inBody) return `The header ${name} does not match the body`;
  }
  return null;
}

async function resultOfRequest(desk: Desk, method: string, params: Fields): Promise<Fields | null> {
  switch (method) {
    case "server/discover":
      return {
        supportedVersions: PROTOCOL_VERSIONS,
        capabilities: CAPABILITIES,
        instructions: desk.instructions,
        ttlMs: DISCOVER_TTL_MS,
        cacheScope: "public",
      };
    case "tools/list":
      return { tools: desk.tools, ttlMs: TOOLS_TTL_MS, cacheScope: "private" };
    case "tools/call":
      return callTool(desk, params);
    default:
      return null;
  }
}

async function answerRequest(desk: Desk, message: unknown, headers: Headers): Promise<Response> {
  const id = idOf(message);
  if (!isFields(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return refuse(400, failed(id, INVALID_REQUEST, "Send one JSON-RPC 2.0 request"));
  }
  if (message.id === undefined) return new Response(null, { status: 202 });
  if (id === null) {
    return refuse(400, failed(id, INVALID_REQUEST, "id must be text or a number"));
  }
  const { method } = message;
  const params = fieldsOf(message.params);
  const meta = fieldsOf(params._meta);
  const mismatch = mismatchOf(headers, method, params, meta);
  if (mismatch !== null) return refuse(400, failed(id, HEADER_MISMATCH, mismatch));
  if (!isFields(meta[CAPABILITIES_FIELD])) {
    return refuse(400, failed(id, INVALID_PARAMS, `params._meta lacks ${CAPABILITIES_FIELD}`));
  }
  try {
    const result = await resultOfRequest(desk, method, params);
    if (result === null) {
      return refuse(404, failed(id, METHOD_NOT_FOUND, `Method not found: ${method}`));
    }
    const signed = {
      resultType: "complete",
      ...result,
      _meta: { [SERVER_FIELD]: desk.serverInfo },
    };
    return Response.json({ jsonrpc: "2.0", id, result: signed } satisfies Reply);
  } catch (error) {
    return Response.json(asReply(id, error));
  }
}

export const onlyPost = (): Response =>
  Response.json({ error: "Send JSON-RPC with POST." }, { status: 405, headers: { allow: "POST" } });

export const unreadable = (): Response =>
  refuse(400, failed(null, PARSE_ERROR, "The body is not valid JSON"));

const versionInBody = (body: unknown) =>
  fieldsOf(fieldsOf(fieldsOf(body).params)._meta)[VERSION_FIELD];

export const messagesIn = (body: unknown): number =>
  Array.isArray(body) ? Math.min(Math.max(body.length, 1), MOST_IN_A_BATCH) : 1;

export async function answerMcp(desk: Desk, body: unknown, headers: Headers): Promise<Response> {
  const inHeader = headers.get("mcp-protocol-version");
  const inBody = versionInBody(body);
  const named = inBody ?? inHeader ?? BATCH_VERSION;
  if (typeof named !== "string" || !PROTOCOL_VERSIONS.includes(named)) {
    const requested = typeof named === "string" ? named : JSON.stringify(named);
    return refuse(
      400,
      failed(idOf(body), UNSUPPORTED_VERSION, `Unsupported protocol version: ${requested}`, {
        supported: PROTOCOL_VERSIONS,
        requested,
      }),
    );
  }
  if (inBody !== undefined || REQUEST_VERSIONS.some((version) => version === named)) {
    return answerRequest(desk, body, headers);
  }
  if (!Array.isArray(body)) {
    const reply = await answerOne(desk, body);
    return reply === null ? new Response(null, { status: 202 }) : Response.json(reply);
  }
  if (named !== BATCH_VERSION || body.length === 0 || body.length > MOST_IN_A_BATCH) {
    const why = `Send one message at a time, or up to ${MOST_IN_A_BATCH} with version ${BATCH_VERSION}`;
    return refuse(400, failed(null, INVALID_REQUEST, why));
  }
  const replies: Reply[] = [];
  for (const message of body) {
    const reply = await answerOne(desk, message);
    if (reply !== null) replies.push(reply);
  }
  return replies.length === 0 ? new Response(null, { status: 202 }) : Response.json(replies);
}
