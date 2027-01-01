import type { FormatId } from "@tessera/core/formats/types";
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
  sleep: async () => {},
  out: () => {},
  err: () => {},
});

describe("tessera.config.json", () => {
  test("what init writes is what the other commands read", () => {
    const file = {
      namespace: "default",
      format: config.format,
      source: config.source,
      translations: config.translations,
    };
    const parsed = { url: config.url, project: config.project, files: [file] };
    expect(parseConfig(JSON.stringify(config))).toEqual(parsed);
    expect(JSON.parse(serializeConfig(parsed))).toEqual(config);
    expect(parseConfig(serializeConfig(parsed))).toEqual(parsed);
    expect(serializeConfig(parsed).endsWith("}\n")).toBe(true);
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
    [JSON.stringify({ ...config, format: "docx" }), "must be one of: json-flat, json-nested, arb"],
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

const files = [
  { source: "app/en.json", translations: "app/{lang}.json" },
  {
    namespace: "android",
    format: "android-xml",
    source: "res/values/strings.xml",
    translations: "res/values-{lang}/strings.xml",
  },
  { namespace: "sheet", format: "csv", source: "texts.csv" },
];
const several = (list: unknown) =>
  JSON.stringify({ url: config.url, project: "demo", format: "json-flat", files: list });

describe("a config with several files", () => {
  test("each file has its namespace, format and place, and a table needs no second place", () => {
    const parsed = parseConfig(several(files));
    expect(parsed.files).toEqual([
      { ...files[0], namespace: "default", format: "json-flat" },
      files[1],
      { ...files[2], translations: "texts.csv" },
    ]);
    expect(parseConfig(serializeConfig(parsed))).toEqual(parsed);
  });

  test.each([
    [several([]), '"files" must be a list with at least one file'],
    [several(["en.json"]), "files[0] must be an object"],
    [several([{ ...files[0], lang: "en" }]), 'files[0]: "lang" is not a known setting'],
    [several([{ ...files[0], namespace: "a/b" }]), "A namespace has 1 to 80 letters"],
    [several([files[0], { ...files[0] }]), 'two files have the namespace "default"'],
    [several([files[0], { ...files[0], namespace: "b" }]), "two files write their translations to"],
    [
      JSON.stringify({ ...config, files }),
      'give "source" and "translations" in each entry of "files"',
    ],
  ])("%s is refused with a reason", (text, reason) => {
    expect(() => parseConfig(text)).toThrow(reason);
  });
});

describe("the path of a language", () => {
  const at = (translations: string, format: FormatId = "json-flat") => ({
    namespace: "default",
    source: "en",
    translations,
    format,
  });

  test("the language goes wherever the pattern says", () => {
    expect(translationPath(at("locales/{lang}.json"), "pt-BR")).toBe("locales/pt-BR.json");
    expect(translationPath(at("l10n/app_{lang}.arb", "arb"), "pt-BR")).toBe("l10n/app_pt_BR.arb");
    expect(translationPath(at("values-{lang}/strings.xml", "android-xml"), "pt-BR")).toBe(
      "values-pt-rBR/strings.xml",
    );
    expect(translationPath(at("{lang}/{lang}.json"), "ja")).toBe("ja/ja.json");
  });

  test.each(["../../etc", "vi/../..", "", "vi.json", "a b"])(
    "a language named %j by the server never becomes a path",
    (lang) => {
      expect(() => translationPath(at("locales/{lang}.json"), lang)).toThrow("not a language tag");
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
