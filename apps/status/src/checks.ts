import { dayOf, forgetOld, readLastChecks, saveOutcomes } from "./store";
import { within } from "./within";

export type StatusEnv = {
  DB: D1Database;
  TARGET: string;
  LIVE_ADDRESS: string;
  CONTACT: string;
};
export type ServiceId = "website" | "api" | "database" | "live";
type Ask = {
  address: string;
  expects: number;
  init?: RequestInit;
};
type Service = {
  id: ServiceId;
  check: (env: StatusEnv, signal: AbortSignal) => Promise<void>;
};
export type Timing = { patienceMs: number; pauseMs: number };

const TIMING: Timing = { patienceMs: 10_000, pauseMs: 3_000 };
const ASKED_TOO_OFTEN = 429;

async function ask(
  { TARGET }: StatusEnv,
  signal: AbortSignal,
  { address, expects, init = {} }: Ask,
): Promise<string | null> {
  const url = new URL(address, TARGET);
  const response = await fetch(url, {
    ...init,
    headers: { ...init.headers, "user-agent": "tessera-status" },
    redirect: "manual",
    signal,
  });
  const body = await response.text();
  if (response.status === ASKED_TOO_OFTEN) return null;
  if (response.status !== expects) throw new Error(`${url.pathname} answered ${response.status}`);
  return body;
}

const PING: RequestInit = {
  method: "POST",
  headers: {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
  },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
};

const EVERY_SERVICE: readonly Service[] = [
  {
    id: "website",
    check: async (env, signal) => {
      const page = await ask(env, signal, { address: "/sign-in", expects: 200 });
      if (page?.includes("<title>Tessera") === false) throw new Error("/sign-in is another page");
    },
  },
  {
    id: "api",
    check: async (env, signal) => {
      await Promise.all([
        ask(env, signal, { address: "/api/v1/openapi.json", expects: 200 }),
        ask(env, signal, { address: "/mcp", expects: 401, init: PING }),
      ]);
    },
  },
  {
    id: "database",
    check: async (env, signal) => {
      const body = await ask(env, signal, { address: "/api/health", expects: 200 });
      if (body !== null && JSON.parse(body).ok !== true) throw new Error("/api/health is not ok");
    },
  },
  {
    id: "live",
    check: async (env, signal) => {
      await ask(env, signal, { address: env.LIVE_ADDRESS, expects: 200 });
    },
  },
];

export const servicesOf = ({ LIVE_ADDRESS }: Pick<StatusEnv, "LIVE_ADDRESS">): Service[] =>
  EVERY_SERVICE.filter(({ id }) => id !== "live" || LIVE_ADDRESS !== "");

async function reasonOfFailure(
  { check }: Service,
  env: StatusEnv,
  { patienceMs, pauseMs }: Timing,
): Promise<string | null> {
  const tryOnce = async () => {
    try {
      await within(patienceMs, (signal) => check(env, signal));
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : "unknown";
    }
  };
  if ((await tryOnce()) === null) return null;
  await new Promise((resolve) => setTimeout(resolve, pauseMs));
  return tryOnce();
}

export async function runChecks(
  env: StatusEnv,
  now = Date.now(),
  timing: Timing = TIMING,
): Promise<void> {
  const at = Math.floor(now / 1000);
  const last = await readLastChecks(env.DB, at);
  const outcomes = await Promise.all(
    servicesOf(env).map(async (service) => {
      const reason = await reasonOfFailure(service, env, timing);
      if (reason !== null) console.warn(`the check of ${service.id} failed: ${reason}`);
      return { service: service.id, hasFailed: reason !== null };
    }),
  );
  await saveOutcomes(env.DB, outcomes, at);
  if (dayOf(Math.max(0, ...last.values())) !== dayOf(at)) await forgetOld(env.DB, at);
}
