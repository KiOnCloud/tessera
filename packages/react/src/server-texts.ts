import { bodyOf, fileAddress, indexAddress, readIndex, readStrings, reasonOf } from "./address.ts";
import type { Key, Namespace } from "./keys.ts";
import { createStore, type Options } from "./store.ts";
import { DEFAULT_NAMESPACE, type Files, fileOf, flat, languagesToTry, textsIn } from "./texts.ts";
import { type Translate, translatorFor } from "./translate.ts";

export type ServerOptions = Omit<Options, "keep"> & { revalidate?: number };
export type StringsOptions = ServerOptions & { namespaces?: readonly string[] };
export type TextOptions<N extends Namespace> = ServerOptions & { namespace?: N };
export type { Key, Namespace };

type Get = (address: string, revalidateSeconds: number) => Promise<string>;
type Remembered = { at: number; etag: string | null; body: string };

const REVALIDATE_SECONDS = 60;
const PATIENCE_MS = 5000;

async function inTime<Result>(work: Promise<Result>): Promise<Result> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("no answer in time")), PATIENCE_MS);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

type NextRequest = RequestInit & { next: { revalidate: number } };

export function getThroughNext(): Get {
  const lastGood = new Map<string, string>();
  return async (address, revalidate) => {
    const request: NextRequest = { next: { revalidate } };
    try {
      const body = await inTime(fetch(address, request).then(bodyOf));
      lastGood.set(address, body);
      return body;
    } catch (error) {
      const body = lastGood.get(address);
      if (body === undefined) throw error;
      return body;
    }
  };
}

export function rememberingGet(now: () => number = Date.now): Get {
  const remembered = new Map<string, Remembered>();
  return async (address, revalidate) => {
    const last = remembered.get(address);
    if (last !== undefined && now() - last.at < revalidate * 1000) return last.body;
    try {
      const headers: HeadersInit = last?.etag ? { "if-none-match": last.etag } : {};
      const answer = await inTime(fetch(address, { headers }));
      const isSame = answer.status === 304 && last !== undefined;
      const body = isSame ? last.body : await inTime(bodyOf(answer));
      const etag = isSame ? last.etag : answer.headers.get("etag");
      remembered.set(address, { at: now(), etag, body });
      return body;
    } catch (error) {
      if (last === undefined) throw error;
      return last.body;
    }
  };
}

export function serverTexts(get: Get) {
  async function getStrings(options: StringsOptions): Promise<Files> {
    const { from, language, fallback, strings = {}, revalidate = REVALIDATE_SECONDS } = options;
    const { namespaces = [DEFAULT_NAMESPACE] } = options;
    const languages = languagesToTry(language, fallback);
    const files = namespaces.flatMap((name) => languages.map((tag) => fileOf(name, tag)));
    const problems: string[] = [];

    const load = async (from: string): Promise<Files> => {
      const listed = readIndex(await get(indexAddress(from), revalidate));
      const wanted = listed.filter(({ file }) => files.includes(file));
      const loaded = await Promise.all(
        wanted.map(async (entry) => {
          try {
            const raw = await get(fileAddress(from, entry), revalidate);
            return [[entry.file, readStrings(raw)] as const];
          } catch (error) {
            problems.push(`${entry.path} did not come from ${from}: ${reasonOf(error)}`);
            return [];
          }
        }),
      );
      return Object.fromEntries(loaded.flat());
    };

    const newest =
      from === undefined
        ? {}
        : await load(from).catch((error: unknown): Files => {
            problems.push(`The texts did not come from ${from}: ${reasonOf(error)}`);
            return {};
          });
    for (const problem of problems) {
      if (options.onError === undefined) console.warn(`[tessera] ${problem}`);
      else options.onError(new Error(problem));
    }
    const all = files.flatMap((file) => {
      const layers = [textsIn(strings, file), textsIn(newest, file)].filter(
        (texts) => texts !== undefined,
      );
      return layers.length === 0
        ? []
        : [[file, Object.fromEntries(layers.flatMap((texts) => [...texts]))] as const];
    });
    if (problems[0] !== undefined && all.every(([, texts]) => flat(texts).size === 0)) {
      throw new Error(
        `${problems[0]} Pass the files of your app as "strings", so that they show when this happens.`,
      );
    }
    return Object.fromEntries(all);
  }

  async function getT<N extends Namespace = "default">(
    options: TextOptions<N>,
  ): Promise<Translate<N>> {
    const { namespace = DEFAULT_NAMESPACE as N, ...rest } = options;
    const strings = await getStrings({ ...rest, namespaces: [namespace] });
    const store = createStore({ ...rest, from: undefined, strings });
    return translatorFor(store.first(), namespace, store);
  }

  return { getStrings, getT };
}
