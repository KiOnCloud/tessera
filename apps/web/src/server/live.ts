import type { LiveIndex } from "@tessera/core/api";
import { contentTypeOf } from "./export-download";
import type { Db, SharedCache } from "./platform";
import type { FileStorage } from "./platform/storage";
import { type LivePublication, placeOfFile, readLive } from "./repo/publications";

const LIVE_SECONDS = 10;
const BROWSER_SECONDS = 15;
const MONTH_SECONDS = 30 * 24 * 60 * 60;
const ADDRESS = /^\/live\/([A-Za-z0-9_-]{22})\/(.+)$/;
const METHODS = "GET, HEAD, OPTIONS";
export const INDEX_FILE = "index.json";
const JSON_TYPE = "application/json; charset=utf-8";

const HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-expose-headers": "etag",
  "cache-control": `public, max-age=${BROWSER_SECONDS}, must-revalidate`,
  "cross-origin-resource-policy": "cross-origin",
  "x-content-type-options": "nosniff",
  "content-security-policy": "default-src 'none'; sandbox",
};

export type Serving = {
  db: Db;
  storage: FileStorage;
  sharedCache: SharedCache | null;
  afterResponse: (task: Promise<unknown>) => void;
  allowsRead: (network: string) => Promise<boolean>;
  network: string | null;
};

const refuse = (status: number, error: string, more: Record<string, string> = {}) =>
  Response.json({ error }, { status, headers: { ...HEADERS, ...more } });
const notFound = () => refuse(404, "There is no such file.");

async function remembered(
  { sharedCache, afterResponse }: Serving,
  name: string,
  seconds: number,
  find: () => Promise<BodyInit | null>,
): Promise<Response | null> {
  const url = `https://live.invalid/${name}`;
  const hit = await sharedCache?.match(url);
  if (hit !== undefined) return hit.headers.has("x-none") ? null : hit;
  const found = await find();
  if (sharedCache !== null) {
    const kept = new Response(found ?? "", {
      headers: {
        "cache-control": `max-age=${found === null ? LIVE_SECONDS : seconds}`,
        ...(found === null ? { "x-none": "1" } : {}),
      },
    });
    afterResponse(sharedCache.put(url, kept));
  }
  return found === null ? null : new Response(found);
}

async function liveAt(serving: Serving, address: string): Promise<LivePublication | null> {
  const found = await remembered(serving, `at/${address}`, LIVE_SECONDS, async () => {
    const live = await readLive(serving.db, address);
    return live === null ? null : JSON.stringify(live);
  });
  return found === null ? null : ((await found.json()) as LivePublication);
}

const indexOf = ({ version, publishedAt, sourceLang, files }: LivePublication): LiveIndex => ({
  version,
  publishedAt,
  sourceLanguage: sourceLang,
  languages: [...new Set(files.map(({ lang }) => lang))],
  files: files.map(({ path, lang, namespace, hash }) => ({ path, lang, namespace, hash })),
});

const isKnownTo = (header: string | null, tag: string) =>
  header?.split(",").some((one) => {
    const given = one.trim().replace(/^W\//, "");
    return given === "*" || given === tag;
  }) ?? false;

function decoded(path: string): string | null {
  try {
    return decodeURIComponent(path);
  } catch {
    return null;
  }
}

export const preflight = () =>
  new Response(null, {
    status: 204,
    headers: {
      ...HEADERS,
      "access-control-allow-methods": METHODS,
      "access-control-allow-headers": "*",
      "access-control-max-age": "86400",
    },
  });

export async function serveLive(request: Request, serving: Serving): Promise<Response> {
  const [, address, path = ""] = ADDRESS.exec(new URL(request.url).pathname) ?? [];
  if (address === undefined) return notFound();
  const { network } = serving;
  if (network !== null && !(await serving.allowsRead(network))) {
    return refuse(429, "Too many requests from this network.", {
      "retry-after": "60",
      "cache-control": "no-store",
    });
  }
  const live = await liveAt(serving, address);
  const name = decoded(path);
  if (live === null || name === null) return notFound();
  const answer = (tag: string, type: string, body: BodyInit | null) => {
    const headers = { ...HEADERS, "content-type": type, etag: `"${tag}"` };
    return isKnownTo(request.headers.get("if-none-match"), headers.etag)
      ? new Response(null, { status: 304, headers })
      : new Response(request.method === "HEAD" ? null : body, { headers });
  };
  if (name === INDEX_FILE) {
    return answer(`${live.id}-${live.version}`, JSON_TYPE, JSON.stringify(indexOf(live)));
  }
  const file = live.files.find((one) => one.path === name);
  if (file === undefined) return notFound();
  const type = contentTypeOf(live.format);
  const unchanged = answer(file.hash, type, null);
  if (unchanged.status === 304 || request.method === "HEAD") return unchanged;
  const place = placeOfFile(live, file.hash);
  const stored = await remembered(serving, place, MONTH_SECONDS, async () => {
    const found = await serving.storage.get(place);
    return found?.bytes ?? null;
  });
  return stored === null ? notFound() : answer(file.hash, type, stored.body);
}
