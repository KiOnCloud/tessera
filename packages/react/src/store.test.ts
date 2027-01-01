import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createStore, type Options, type Store } from "./store.ts";

const FROM = "https://tessera.test/live/abc";
type Published = Record<string, Record<string, string>>;

let published: Published;
let asked: string[];
let isDown: boolean;
let kept: Map<string, string>;

const entry = (path: string) => {
  const name = path.replace(/\.json$/, "");
  const at = name.lastIndexOf("/");
  return {
    path,
    lang: name.slice(at + 1),
    namespace: at < 0 ? "default" : name.slice(0, at),
    hash: JSON.stringify(published[path]),
  };
};

beforeEach(() => {
  published = { "en.json": { pay: "Pay" }, "vi.json": { pay: "Trả tiền" } };
  asked = [];
  isDown = false;
  kept = new Map();
  vi.stubGlobal("window", { addEventListener: vi.fn(), removeEventListener: vi.fn() });
  vi.stubGlobal("document", {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    visibilityState: "visible",
  });
  vi.stubGlobal("localStorage", {
    getItem: (name: string) => kept.get(name) ?? null,
    setItem: (name: string, value: string) => kept.set(name, value),
  });
  vi.stubGlobal("fetch", async (address: URL | string) => {
    const path = String(address).slice(FROM.length + 1);
    asked.push(path);
    if (isDown) throw new Error("offline");
    if (path === "index.json") return Response.json({ files: Object.keys(published).map(entry) });
    return Response.json(published[path]);
  });
});
afterEach(() => vi.unstubAllGlobals());

const problems: string[] = [];
const opened = (options: Partial<Options> = {}) =>
  createStore({
    from: FROM,
    language: "vi",
    fallback: "en",
    onError: ({ message }) => problems.push(message),
    ...options,
  });
const pay = (store: Store, shown = store.now()) => {
  const found = shown.find("default", "pay");
  return typeof found === "string" ? found : found.text;
};

test("the texts of the app show first, and the published ones take their place", async () => {
  const store = opened({ strings: { vi: { pay: "Trả" } } });
  expect(pay(store)).toBe("Trả");
  store.start();
  await vi.waitFor(() => expect(pay(store)).toBe("Trả tiền"));
  expect(pay(store, store.first())).toBe("Trả");
});

test("a text that may still come is no missing text", async () => {
  const store = opened();
  expect(store.now().find("default", "other")).toBe("coming");
  expect(store.now().loading).toBe(true);
  store.start();
  await vi.waitFor(() => expect(store.now().find("default", "other")).toBe("missing"));
  expect(store.now().loading).toBe(false);
});

test("a text comes from the parent language, then from the fallback", async () => {
  published["en.json"] = { pay: "Pay", stop: "Stop" };
  const store = opened({ language: "vi-VN" });
  store.start();
  await vi.waitFor(() => expect(store.now().loading).toBe(false));
  expect(pay(store)).toBe("Trả tiền");
  expect(store.now().find("default", "stop")).toEqual({ text: "Stop", language: "en" });
});

test("only the files that changed are asked for again", async () => {
  const store = opened();
  store.start();
  await vi.waitFor(() => expect(store.now().loading).toBe(false));
  expect(asked).toEqual(["index.json", "vi.json", "en.json"]);
  asked.length = 0;
  published["vi.json"] = { pay: "Thanh toán" };
  store.start();
  await vi.waitFor(() => expect(pay(store)).toBe("Thanh toán"));
  expect(asked).toEqual(["index.json", "vi.json"]);
});

test("without an answer the texts of the app stay, and the problem is told once", async () => {
  isDown = true;
  problems.length = 0;
  const store = opened({ strings: { vi: { pay: "Trả" } } });
  store.start();
  await vi.waitFor(() => expect(store.now().loading).toBe(false));
  store.start();
  await vi.waitFor(() => expect(asked).toHaveLength(2));
  expect(pay(store)).toBe("Trả");
  expect(store.now().find("default", "other")).toBe("missing");
  expect(problems).toEqual([`The texts did not come from ${FROM}: offline`]);
});

test("the next visit starts with the kept copy, and a new build of the app puts it aside", async () => {
  const strings = { vi: { pay: "Trả" } };
  const store = opened({ strings });
  store.start();
  await vi.waitFor(() => expect(pay(store)).toBe("Trả tiền"));
  const next = opened({ strings });
  expect(pay(next)).toBe("Trả tiền");
  expect(pay(next, next.first())).toBe("Trả");
  expect(pay(opened({ strings: { vi: { pay: "Mua" } } }))).toBe("Mua");
  expect(pay(opened({ strings, keep: false }))).toBe("Trả");
  kept.set(`tessera ${FROM}`, "not json");
  expect(pay(opened({ strings }))).toBe("Trả");
});

test("the language changes when its texts are here, and not before", async () => {
  const store = opened({ language: "en", fallback: undefined });
  store.start();
  await vi.waitFor(() => expect(store.now().loading).toBe(false));
  const changed = store.setLanguage("vi");
  expect(store.now()).toMatchObject({ language: "en", loading: true });
  await changed;
  await vi.waitFor(() => expect(store.now()).toMatchObject({ language: "vi", loading: false }));
  expect(pay(store)).toBe("Trả tiền");
});

test("the language stays when its texts do not come, and comes with the next try", async () => {
  const store = opened({ language: "en", fallback: undefined });
  store.start();
  await vi.waitFor(() => expect(store.now().loading).toBe(false));
  isDown = true;
  await store.setLanguage("vi");
  expect(store.now().language).toBe("en");
  isDown = false;
  await store.setLanguage("vi");
  await vi.waitFor(() => expect(store.now().language).toBe("vi"));
});

test("a language that the project does not have shows the fallback", async () => {
  const store = opened({ language: "fr" });
  store.start();
  await vi.waitFor(() => expect(store.now().loading).toBe(false));
  expect(store.now().language).toBe("fr");
  expect(pay(store)).toBe("Pay");
});

test("a namespace is asked for when something needs it", async () => {
  published["shop/vi.json"] = { buy: "Mua" };
  const store = opened();
  store.start();
  await vi.waitFor(() => expect(store.now().loading).toBe(false));
  expect(store.now().find("shop", "buy")).toBe("coming");
  await store.need(["shop"]);
  await vi.waitFor(() =>
    expect(store.now().find("shop", "buy")).toEqual({ text: "Mua", language: "vi" }),
  );
});

test("an edit shows at once, outlives an old answer, and gives way to a newer one", async () => {
  const store = opened();
  store.start();
  await vi.waitFor(() => expect(store.now().loading).toBe(false));
  store.edit("default", "vi", "pay", "Thanh toán");
  expect(pay(store)).toBe("Thanh toán");
  published["vi.json"] = { pay: "Trả tiền", stop: "Dừng" };
  await store.start();
  await vi.waitFor(() => expect(store.now().find("default", "stop")).toHaveProperty("text"));
  expect(pay(store)).toBe("Thanh toán");
  published["vi.json"] = { pay: "Trả ngay" };
  store.start();
  await vi.waitFor(() => expect(pay(store)).toBe("Trả ngay"));
});

test("a language from the address of a page asks for nothing that is not published", async () => {
  const store = opened({ language: "../../secret", fallback: undefined });
  store.start();
  await vi.waitFor(() => expect(store.now().loading).toBe(false));
  expect(asked).toEqual(["index.json"]);
});
