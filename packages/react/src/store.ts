import {
  bodyOf,
  fileAddress,
  indexAddress,
  type Listed,
  readIndex,
  readStrings,
  reasonOf,
} from "./address.ts";
import { type KeptTexts, openKeptCopy } from "./kept-copy.ts";
import {
  DEFAULT_NAMESPACE,
  type Files,
  fileOf,
  flat,
  languagesToTry,
  namespaceOfFile,
  sameTexts,
  type Texts,
  textsIn,
  withParents,
} from "./texts.ts";

export type Options = {
  from?: string | undefined;
  language: string;
  fallback?: string | readonly string[] | undefined;
  strings?: Files | undefined;
  timeZone?: string | undefined;
  keep?: boolean | undefined;
  onError?: ((error: Error) => void) | undefined;
};

export type Found = { text: string; language: string };
export type Lookup = Found | "coming" | "missing";

export type Shown = {
  readonly language: string;
  readonly languages: readonly string[];
  readonly loading: boolean;
  readonly find: (namespace: string, key: string) => Lookup;
  readonly made: Map<string, unknown>;
};

export type Seen = (text: string, namespace: string, key: string, language: string) => void;
export type Known = { namespace: string; language: string; texts: Texts };
type Edit = { text: string; before: string | undefined };
type Arrival = Listed & { raw: string; texts: Texts };

const PATIENCE_MS = 10_000;
const LOOK_AGAIN_MS = 60_000;

export type Store = ReturnType<typeof createStore>;

export function createStore(given: Options) {
  const { from } = given;
  const inBrowser = typeof window !== "undefined";
  let options = given;
  let app: Files = given.strings ?? {};
  let language = given.language;
  let wanted = given.language;

  const namespaces = new Set([DEFAULT_NAMESPACE, ...Object.keys(app).map(namespaceOfFile)]);
  const newest = new Map<string, KeptTexts>();
  const edits = new Map<string, Map<string, Edit>>();
  const merged = new Map<string, Texts | undefined>();
  const settled = new Set<string>();
  const listeners = new Set<() => void>();
  const reported = new Set<string>();
  const copy =
    from !== undefined && given.keep !== false && inBrowser ? openKeptCopy(from) : undefined;
  let listed: readonly Listed[] = [];
  let looking = from !== undefined;
  let onSeen: Seen | undefined;

  function textsOf(file: string): Texts | undefined {
    if (merged.has(file)) return merged.get(file);
    const layers = [textsIn(app, file), newest.get(file)?.texts].filter(
      (texts) => texts !== undefined,
    );
    const changed = edits.get(file);
    let texts = layers.length > 1 ? new Map(layers.flatMap((layer) => [...layer])) : layers[0];
    if (changed !== undefined) {
      const edited = new Map(texts);
      for (const [key, { text }] of changed) {
        if (text === "") edited.delete(key);
        else edited.set(key, text);
      }
      texts = edited;
    }
    merged.set(file, texts);
    return texts;
  }

  const hasLanguage = (tag: string, read: (file: string) => Texts | undefined): boolean =>
    [...namespaces].every((namespace) =>
      withParents(tag).some((language) => read(fileOf(namespace, language)) !== undefined),
    );

  function picture(
    read: (file: string) => Texts | undefined,
    comes: (file: string) => boolean,
  ): Shown {
    const languages = languagesToTry(language, options.fallback);
    return {
      language,
      languages,
      loading: looking && (wanted !== language || !hasLanguage(language, read)),
      made: new Map(),
      find(namespace, key) {
        for (const tag of languages) {
          const text = read(fileOf(namespace, tag))?.get(key);
          if (text !== undefined) return { text, language: tag };
        }
        return languages.some((tag) => comes(fileOf(namespace, tag))) ? "coming" : "missing";
      },
    };
  }

  const mayCome = (file: string) => from !== undefined && !settled.has(file);
  const first = picture(
    (file) => textsIn(given.strings ?? {}, file),
    () => from !== undefined,
  );
  let now = first;

  function publish(): void {
    now = picture(textsOf, mayCome);
    for (const listener of [...listeners]) listener();
  }

  for (const [file, texts] of copy?.textsBesides(app) ?? []) newest.set(file, texts);
  if (newest.size > 0) publish();

  function report(message: string): void {
    if (reported.has(message)) return;
    reported.add(message);
    if (options.onError === undefined) console.warn(`[tessera] ${message}`);
    else options.onError(new Error(message));
  }

  const neededFiles = (tags: readonly string[]) =>
    [...namespaces].flatMap((namespace) => tags.map((tag) => fileOf(namespace, tag)));

  const isChanged = ({ file, hash }: Listed) => newest.get(file)?.hash !== hash;

  function take({ file, hash, raw, texts }: Arrival): void {
    for (const [key, { before }] of edits.get(file) ?? []) {
      if (texts.get(key) !== before) edits.get(file)?.delete(key);
    }
    newest.set(file, { hash, texts });
    merged.delete(file);
    copy?.keep(app, file, hash, raw);
  }

  let round = new AbortController();
  let lookedAt = 0;
  let next: Promise<void> | null = null;

  async function bring(files: readonly string[], { signal }: AbortController): Promise<boolean> {
    const wantedFiles = listed.filter((entry) => files.includes(entry.file) && isChanged(entry));
    const arrivals = await Promise.all(
      wantedFiles.map(async (entry): Promise<Arrival | null> => {
        try {
          const address = fileAddress(from ?? "", entry);
          const raw = await bodyOf(
            await fetch(address, { cache: "no-cache", credentials: "omit", signal }),
          );
          return { ...entry, raw, texts: flat(readStrings(raw)) };
        } catch (error) {
          report(`${entry.path} did not come from ${from}: ${reasonOf(error)}`);
          return null;
        }
      }),
    );
    for (const arrival of arrivals) if (arrival !== null) take(arrival);
    for (const file of files) settled.add(file);
    return !arrivals.includes(null);
  }

  async function look(): Promise<void> {
    if (from === undefined) return;
    round.abort();
    const mine = new AbortController();
    round = mine;
    lookedAt = Date.now();
    looking = true;
    const patience = setTimeout(() => mine.abort(new Error("no answer in time")), PATIENCE_MS);
    const isOver = () => round !== mine;
    const own = withParents(wanted);
    const others = languagesToTry(wanted, options.fallback).filter((tag) => !own.includes(tag));
    try {
      const request = { cache: "no-cache", credentials: "omit", signal: mine.signal } as const;
      listed = readIndex(await bodyOf(await fetch(indexAddress(from), request)));
      if (isOver()) return;
      const cameWhole = await bring(neededFiles(own), mine);
      if (isOver()) return;
      if (cameWhole || hasLanguage(wanted, textsOf)) language = wanted;
      if (others.length > 0) publish();
      await bring(neededFiles(others), mine);
    } catch (error) {
      if (isOver()) return;
      report(`The texts did not come from ${from}: ${reasonOf(error)}`);
      for (const file of neededFiles([...own, ...others])) settled.add(file);
    } finally {
      clearTimeout(patience);
    }
    if (isOver()) return;
    looking = false;
    publish();
  }

  function lookSoon(): Promise<void> {
    next ??= Promise.resolve().then(() => {
      next = null;
      return look();
    });
    return next;
  }

  function lookAgain(): void {
    if (document.visibilityState !== "visible" || Date.now() - lookedAt < LOOK_AGAIN_MS) return;
    void lookSoon();
  }

  function setLanguage(to: string): Promise<void> {
    if (to === wanted && to === language) return Promise.resolve();
    wanted = to;
    const isHere = from === undefined || hasLanguage(to, textsOf);
    if (isHere) language = to;
    looking = from !== undefined;
    publish();
    const looked = lookSoon();
    return isHere ? Promise.resolve() : looked;
  }

  return {
    from,
    report,
    setLanguage,
    timeZone: () => options.timeZone,
    first: () => first,
    now: () => now,
    seen: () => onSeen,

    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    need(names: readonly string[]): Promise<void> {
      const unknown = names.filter((name) => !namespaces.has(name));
      for (const name of unknown) namespaces.add(name);
      return unknown.length > 0 && lookedAt > 0 ? lookSoon() : Promise.resolve();
    },

    start() {
      void lookSoon();
      window.addEventListener("focus", lookAgain);
      document.addEventListener("visibilitychange", lookAgain);
      return () => {
        window.removeEventListener("focus", lookAgain);
        document.removeEventListener("visibilitychange", lookAgain);
      };
    },

    update(given: Options) {
      const files = given.strings ?? {};
      const changed = Object.keys(files).filter(
        (file) => !sameTexts(textsIn(app, file), textsIn(files, file)),
      );
      const isOther =
        changed.length > 0 ||
        given.timeZone !== options.timeZone ||
        String(given.fallback) !== String(options.fallback);
      options = given;
      if (!isOther) return;
      app = { ...app, ...files };
      for (const file of changed) {
        namespaces.add(namespaceOfFile(file));
        newest.delete(file);
        merged.delete(file);
        settled.delete(file);
      }
      publish();
      if (lookedAt > 0) void lookSoon();
    },

    watch(seen: Seen) {
      onSeen = seen;
      publish();
    },

    namespacesThere: () => [...new Set(listed.map(({ file }) => namespaceOfFile(file)))],

    known: (): Known[] =>
      [...namespaces].flatMap((namespace) =>
        now.languages.map((tag) => ({
          namespace,
          language: tag,
          texts: textsOf(fileOf(namespace, tag)) ?? new Map(),
        })),
      ),

    edit(namespace: string, tag: string, key: string, text: string) {
      const file = fileOf(namespace, tag);
      const changes = edits.get(file) ?? new Map<string, Edit>();
      const published = (newest.get(file)?.texts ?? textsIn(app, file))?.get(key);
      const before = changes.has(key) ? changes.get(key)?.before : published;
      edits.set(file, changes.set(key, { text, before }));
      merged.delete(file);
      publish();
    },
  };
}
