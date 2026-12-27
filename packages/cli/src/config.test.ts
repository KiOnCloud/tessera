import { describe, expect, test } from "vitest";
import { checkUrl, parseConfig, requireKey, serializeConfig, translationPath } from "./config";

const config = {
  url: "https://tessera.example.com",
  project: "demo",
  format: "json-flat",
  source: "locales/en.json",
  translations: "locales/{lang}.json",
} as const;

const context = (env: Record<string, string | undefined>) => ({
  cwd: ".",
  env,
  fetch,
  out: () => {},
  err: () => {},
});

describe("tessera.config.json", () => {
  test("what init writes is what the other commands read", () => {
    expect(parseConfig(serializeConfig(config))).toEqual(config);
    expect(serializeConfig(config).endsWith("}\n")).toBe(true);
  });

  test("a trailing slash on the server address is dropped", () => {
    expect(parseConfig(JSON.stringify({ ...config, url: "http://localhost:3000/" })).url).toBe(
      "http://localhost:3000",
    );
  });

  test.each([
    ["{", "tessera.config.json is not valid JSON"],
    ["[]", "must hold one JSON object"],
    [JSON.stringify({ ...config, url: undefined }), '"url" is required'],
    [JSON.stringify({ ...config, url: "tessera.example.com" }), "must be the address"],
    [JSON.stringify({ ...config, url: "ftp://tessera.example.com" }), "must be the address"],
    [JSON.stringify({ ...config, format: "yaml" }), "must be one of: json-flat, json-nested, arb"],
    [JSON.stringify({ ...config, translations: "locales/vi.json" }), "must contain {lang}"],
    [JSON.stringify({ ...config, sorce: "x" }), '"sorce" is not a known setting'],
  ])("%s is refused with a reason", (text, reason) => {
    expect(() => parseConfig(text)).toThrow(reason);
  });

  test("a key in the file is refused, with the place it belongs", () => {
    expect(() => parseConfig(JSON.stringify({ ...config, apiKey: "tsr_x" }))).toThrow(
      'remove "apiKey". The API key is read from the TESSERA_API_KEY environment variable',
    );
  });
});

describe("the path of a language", () => {
  test("the language goes wherever the pattern says", () => {
    expect(translationPath("locales/{lang}.json", "pt-BR")).toBe("locales/pt-BR.json");
    expect(translationPath("lib/l10n/app_{lang}.arb", "vi")).toBe("lib/l10n/app_vi.arb");
    expect(translationPath("{lang}/{lang}.json", "ja")).toBe("ja/ja.json");
  });

  test.each(["../../etc", "vi/../..", "", "vi.json", "a b"])(
    "a language named %j by the server never becomes a path",
    (lang) => {
      expect(() => translationPath("locales/{lang}.json", lang)).toThrow("not a language tag");
    },
  );
});

describe("the server address and the key", () => {
  test("an address needs a scheme", () => {
    expect(checkUrl("https://t.example.com//", "--url")).toBe("https://t.example.com");
    expect(() => checkUrl("localhost:3000", "--url")).toThrow("--url must be the address");
  });

  test("the key comes from the environment and nowhere else", () => {
    expect(requireKey(context({ TESSERA_API_KEY: " tsr_abc " }))).toBe("tsr_abc");
    expect(() => requireKey(context({}))).toThrow("Set TESSERA_API_KEY");
    expect(() => requireKey(context({ TESSERA_API_KEY: "  " }))).toThrow("Set TESSERA_API_KEY");
  });
});
