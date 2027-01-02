import { type StatusEnv, servicesOf } from "./checks";
import { type Facts, factsOf, jsonOf } from "./facts";
import { pathOf, statusPage } from "./page";
import { RENEW } from "./renew";
import { readRecords } from "./store";
import { LANGUAGES } from "./texts";
import { within } from "./within";

const PATIENCE_MS = 5_000;
const HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "content-security-policy":
    "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};
const SHORT = "public, max-age=300";

const answer = (body: string, type: string, cache: string, status = 200) =>
  new Response(body, {
    status,
    headers: { ...HEADERS, "content-type": `${type}; charset=utf-8`, "cache-control": cache },
  });

async function readFacts(env: StatusEnv, now: number): Promise<Facts | null> {
  try {
    const records = await within(PATIENCE_MS, () => readRecords(env.DB, now));
    return factsOf(
      records,
      now,
      servicesOf(env).map(({ id }) => id),
    );
  } catch (error) {
    console.error("the figures could not be read", error);
    return null;
  }
}

export async function respond(
  request: Request,
  env: StatusEnv,
  style: string,
  nowMs = Date.now(),
): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    const refused = answer("Only GET and HEAD\n", "text/plain", "no-store", 405);
    refused.headers.set("allow", "GET, HEAD");
    return refused;
  }
  const now = Math.floor(nowMs / 1000);
  const { pathname } = new URL(request.url);
  const language = LANGUAGES.find((one) => pathOf(one) === pathname);
  if (language !== undefined) {
    return answer(
      statusPage(language, await readFacts(env, now), env, now),
      "text/html",
      "no-cache",
    );
  }
  if (pathname === "/status.json") {
    const facts = await readFacts(env, now);
    const isKnown = facts !== null;
    const body = JSON.stringify(jsonOf(facts));
    const cache = isKnown ? "public, max-age=30" : "no-store";
    const json = answer(body, "application/json", cache, isKnown ? 200 : 503);
    json.headers.set("access-control-allow-origin", "*");
    return json;
  }
  if (pathname === "/style.css") return answer(style, "text/css", SHORT);
  if (pathname === "/renew.js") return answer(RENEW, "text/javascript", SHORT);
  return answer("Not found\n", "text/plain", "no-store", 404);
}
