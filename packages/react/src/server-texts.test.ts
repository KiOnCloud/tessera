import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { getThroughNext, rememberingGet, serverTexts } from "./server-texts.ts";

const FROM = "https://tessera.test/live/abc";
let texts: Record<string, string>;
let isDown: boolean;
let asked: { address: string; init: RequestInit & { next?: unknown } }[];

beforeEach(() => {
  texts = { pay: "Trả tiền {amount, number}" };
  isDown = false;
  asked = [];
  vi.stubGlobal("fetch", async (address: string, init: RequestInit) => {
    asked.push({ address, init });
    if (isDown) return new Response("gone", { status: 502 });
    const etag = `"${encodeURIComponent(JSON.stringify(texts))}"`;
    if (new Headers(init.headers).get("if-none-match") === etag) {
      return new Response(null, { status: 304 });
    }
    return Response.json(
      address.endsWith("/index.json")
        ? { files: [{ path: "vi.json", lang: "vi", namespace: "default", hash: "1" }] }
        : texts,
      { headers: { etag } },
    );
  });
});
afterEach(() => vi.unstubAllGlobals());

const quiet = { onError: () => undefined };

test("a server shows the newest texts, and those of the app where the address has none", async () => {
  const { getT } = serverTexts(rememberingGet());
  const t = await getT({
    from: FROM,
    language: "vi",
    fallback: "en",
    strings: { vi: { pay: "Trả", stop: "Dừng" }, en: { stop: "Stop", help: "Help" } },
  });
  expect(t("pay", { amount: 1234 })).toBe("Trả tiền 1.234");
  expect([t("stop"), t("help"), t("nobody.has")]).toEqual(["Dừng", "Help", "nobody.has"]);
});

test("a server asks again after the given seconds, and hears that nothing changed", async () => {
  let now = 0;
  const { getStrings } = serverTexts(rememberingGet(() => now));
  const read = () => getStrings({ from: FROM, language: "vi", revalidate: 60 });
  const first = await read();
  now = 59_000;
  await read();
  expect(asked).toHaveLength(2);
  now = 60_000;
  expect(await read()).toEqual(first);
  expect(asked).toHaveLength(4);
  now = 120_000;
  isDown = true;
  expect(await read()).toEqual(first);
});

test("the texts of the app show when the address is dead, and nothing at all is an error", async () => {
  isDown = true;
  const { getT } = serverTexts(rememberingGet());
  const t = await getT({ from: FROM, language: "vi", strings: { vi: { pay: "Trả" } }, ...quiet });
  expect(t("pay")).toBe("Trả");
  await expect(getT({ from: FROM, language: "vi", ...quiet })).rejects.toThrow("status 502");
});

test("in Next.js every request tells how long the page is good for", async () => {
  const { getStrings } = serverTexts(getThroughNext());
  await getStrings({ from: FROM, language: "vi", revalidate: 30 });
  await getStrings({ from: FROM, language: "vi", revalidate: 30 });
  expect(asked.map(({ init }) => init.next)).toEqual(Array(4).fill({ revalidate: 30 }));
});

test("in Next.js the last published texts stay when the address dies", async () => {
  const { getStrings } = serverTexts(getThroughNext());
  const ask = { from: FROM, language: "vi", strings: { vi: { pay: "Trả" } } };
  const published = await getStrings(ask);
  isDown = true;
  expect(await getStrings(ask)).toEqual(published);
});
