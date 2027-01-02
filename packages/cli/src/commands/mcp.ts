import type { Context } from "../context";
import type { Credential } from "../logins";

const VERSION_FIELD = "io.modelcontextprotocol/protocolVersion";
const TIMEOUT_MS = 120_000;
const TOO_MANY_REQUESTS = 429;
const MOST_WAITS = 3;
const LONGEST_WAIT_SECONDS = 60;
const PARSE_ERROR = -32700;
const INTERNAL_ERROR = -32603;

type Id = string | number;
type Message = Readonly<Record<string, unknown>>;
type Bridge = { url: string; credential: Credential };

const isMessage = (value: unknown): value is Message =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const fieldsOf = (value: unknown): Message => (isMessage(value) ? value : {});
const isId = (value: unknown): value is Id =>
  typeof value === "string" || typeof value === "number";

const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const waitingFor = (message: unknown): Id[] =>
  (Array.isArray(message) ? message : [message]).flatMap((entry: unknown) => {
    const { id, method } = fieldsOf(entry);
    return typeof method === "string" && isId(id) ? [id] : [];
  });

const inHeader = (text: string) =>
  /^[!-~]([ -~]*[!-~])?$/.test(text) && !text.startsWith("=?base64?")
    ? text
    : `=?base64?${Buffer.from(text).toString("base64")}?=`;

function headersFor(message: unknown, agreed: string | null): Record<string, string> {
  const { method, params } = fieldsOf(message);
  const named = fieldsOf(fieldsOf(params)._meta)[VERSION_FIELD];
  if (typeof named !== "string" || typeof method !== "string") {
    return agreed === null ? {} : { "mcp-protocol-version": agreed };
  }
  const { name } = fieldsOf(params);
  return {
    "mcp-protocol-version": named,
    "mcp-method": method,
    ...(method === "tools/call" && typeof name === "string" ? { "mcp-name": inHeader(name) } : {}),
  };
}

const reasonIn = (answer: unknown): string | null => {
  const { error } = fieldsOf(answer);
  if (typeof error === "string") return error;
  const { message } = fieldsOf(error);
  return typeof message === "string" ? message : null;
};

export async function bridge(context: Context, { url, credential }: Bridge): Promise<number> {
  const address = `${url}/mcp`;
  const running = new Map<Id, AbortController>();
  let agreed: string | null = null;

  const reply = (message: unknown) => context.out(JSON.stringify(message));
  const fail = (ids: readonly Id[], message: string) => {
    context.err(`[tessera mcp] ${message}`);
    for (const id of ids) reply({ jsonrpc: "2.0", id, error: { code: INTERNAL_ERROR, message } });
  };

  async function post(line: string, message: unknown, stop: AbortSignal): Promise<Response> {
    for (let waits = 0; ; waits++) {
      const response = await context.fetch(address, {
        method: "POST",
        redirect: "manual",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${credential.token}`,
          ...headersFor(message, agreed),
        },
        body: line,
        signal: AbortSignal.any([stop, AbortSignal.timeout(TIMEOUT_MS)]),
      });
      const seconds = Number(response.headers.get("retry-after") ?? "");
      const waitable = seconds > 0 && seconds <= LONGEST_WAIT_SECONDS;
      if (response.status !== TOO_MANY_REQUESTS || !waitable || waits === MOST_WAITS) {
        return response;
      }
      context.err(`[tessera mcp] Too many requests. Trying again in ${seconds} seconds.`);
      await context.sleep(seconds * 1000);
    }
  }

  function noteVersion(message: unknown, answer: unknown): void {
    if (fieldsOf(message).method !== "initialize") return;
    const { protocolVersion } = fieldsOf(fieldsOf(answer).result);
    if (typeof protocolVersion === "string") agreed = protocolVersion;
  }

  async function forward(line: string, message: unknown, stop: AbortSignal): Promise<void> {
    const ids = waitingFor(message);
    let response: Response;
    let text: string;
    try {
      response = await post(line, message, stop);
      text = await response.text();
    } catch (error) {
      if (stop.aborted) return;
      const late = error instanceof Error && error.name === "TimeoutError";
      fail(ids, `Could not reach ${url} (${late ? "no answer in time" : "no connection"}).`);
      return;
    }
    const answer = parsed(text);
    const replies = Array.isArray(answer) ? answer : [answer];
    if (fieldsOf(replies[0]).jsonrpc !== "2.0") {
      if (ids.length === 0 && response.ok) return;
      const advice =
        response.status === 401 && credential.kind === "login" ? " Run tessera login again." : "";
      fail(ids, `${reasonIn(answer) ?? `${url} answered ${response.status}.`}${advice}`);
      return;
    }
    noteVersion(message, answer);
    for (const entry of replies) reply(entry);
    const answered = replies.map((entry) => fieldsOf(entry).id);
    const left = ids.filter((id) => !answered.includes(id));
    if (left.length > 0) fail(left, reasonIn(replies[0]) ?? `${url} did not answer this request.`);
  }

  const open = new Set<Promise<void>>();
  let before: Promise<void> = Promise.resolve();
  for await (const line of context.input) {
    if (line.trim() === "") continue;
    const message = parsed(line);
    if (message === undefined) {
      const error = { code: PARSE_ERROR, message: "The line is not valid JSON" };
      reply({ jsonrpc: "2.0", id: null, error });
      continue;
    }
    const { method, params } = fieldsOf(message);
    if (method === "notifications/cancelled") {
      const { requestId } = fieldsOf(params);
      if (isId(requestId)) running.get(requestId)?.abort();
      continue;
    }
    const stop = new AbortController();
    const ids = waitingFor(message);
    for (const id of ids) running.set(id, stop);
    const sent = before.then(() => forward(line, message, stop.signal));
    if (method === "initialize") before = sent;
    open.add(sent);
    void sent.finally(() => {
      for (const id of ids) running.delete(id);
      open.delete(sent);
    });
  }
  await Promise.all(open);
  return 0;
}
