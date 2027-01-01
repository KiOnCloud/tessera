import { reasonOf } from "./address.ts";
import { edit } from "./editing.ts";
import { listenForEditing } from "./listen.ts";
import { piecesOf } from "./pieces.ts";
import { asText, type Given } from "./show-message.ts";
import { createStore, type Options, type Store } from "./store.ts";
import { DEFAULT_NAMESPACE } from "./texts.ts";

const KEY = "data-t";
const NAMESPACE = "data-t-namespace";
const VALUES = "data-t-values";
const ATTRIBUTES = ["placeholder", "title", "alt", "aria-label"] as const;
const OWN = [KEY, ...ATTRIBUTES.map((name) => `${KEY}-${name}`)];
const SELECTOR = OWN.map((name) => `[${name}]`).join(",");

export type PageOptions = Options & { editing?: boolean | string };

let store: Store | null = null;
let stop = () => {};

function valuesOf(element: Element, { report }: Store): Given {
  const raw = element.getAttribute(VALUES);
  if (raw === null) return {};
  try {
    const values: unknown = JSON.parse(raw);
    return typeof values === "object" && values !== null ? (values as Given) : {};
  } catch (error) {
    report(`${VALUES} of an element is not JSON: ${reasonOf(error)}`);
    return {};
  }
}

function textIn(store: Store, namespace: string, key: string, values: Given): string | null {
  const shown = store.now();
  if (typeof shown.find(namespace, key) === "string") return null;
  const { pieces, language } = piecesOf(shown, store, { namespace, key, values });
  const text = asText(pieces);
  store.seen()?.(text, namespace, key, language);
  return text;
}

function paint(store: Store, root: ParentNode): void {
  const found = [...root.querySelectorAll(SELECTOR)];
  if (root instanceof Element && root.matches(SELECTOR)) found.unshift(root);
  const needed = new Set<string>();
  for (const element of found) {
    const namespace = element.getAttribute(NAMESPACE) ?? DEFAULT_NAMESPACE;
    needed.add(namespace);
    const values = valuesOf(element, store);
    const textOf = (name: string) => {
      const key = element.getAttribute(name);
      return key === null ? null : textIn(store, namespace, key, values);
    };
    const words = textOf(KEY);
    if (words !== null && element.textContent !== words) element.textContent = words;
    for (const name of ATTRIBUTES) {
      const said = textOf(`${KEY}-${name}`);
      if (said !== null && element.getAttribute(name) !== said) element.setAttribute(name, said);
    }
  }
  void store.need([...needed]);
}

export function start({ editing = true, ...options }: PageOptions): void {
  stop();
  const started = createStore(options);
  store = started;
  const paintAll = () => {
    document.documentElement.lang = started.now().language;
    paint(started, document);
  };
  const observer = new MutationObserver((changes) => {
    for (const { target, addedNodes } of changes) {
      if (target instanceof Element && target.matches(SELECTOR)) paint(started, target);
      for (const node of addedNodes) if (node instanceof Element) paint(started, node);
    }
  });
  const endings = [
    started.subscribe(paintAll),
    listenForEditing(started, editing, () => Promise.resolve({ edit })),
    started.start(),
    () => observer.disconnect(),
  ];
  paintAll();
  observer.observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributeFilter: [...OWN, NAMESPACE, VALUES],
  });
  stop = () => {
    for (const end of endings) end?.();
  };
}

function current(): Store {
  if (store === null) throw new Error("Call Tessera.start first.");
  return store;
}

export const t = (key: string, values: Given = {}, namespace = DEFAULT_NAMESPACE): string =>
  textIn(current(), namespace, key, values) ?? key;
export const setLanguage = (language: string): Promise<void> => current().setLanguage(language);
export const onChange = (listener: () => void): (() => void) => current().subscribe(listener);

const script = document.currentScript;
if (script instanceof HTMLScriptElement && script.dataset.from !== undefined) {
  const { from, language, fallback, editing } = script.dataset;
  const begin = () =>
    start({
      from,
      language: language ?? (document.documentElement.lang || "en"),
      fallback: fallback?.split(",").map((tag) => tag.trim()),
      editing: editing === undefined ? true : editing === "false" ? false : editing,
    });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", begin);
  else begin();
}
