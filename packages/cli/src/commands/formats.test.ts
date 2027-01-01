import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileAdapterFor } from "@tessera/core/formats/file-adapters";
import type { FormatId } from "@tessera/core/formats/types";
import { writeLanguages } from "@tessera/core/formats/write-languages";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { type StandIn, startStandIn } from "../../test/stand-in-server";
import { makeWorkspace, type Workspace } from "../../test/workspace";

let server: StandIn;
let workspace: Workspace;
let env: Record<string, string>;

beforeEach(async () => {
  server = await startStandIn();
  workspace = await makeWorkspace();
  env = { TESSERA_API_KEY: server.key };
});

afterEach(async () => {
  await server.close();
  await workspace.remove();
});

const init = (source: string) =>
  workspace.tessera(["init", "--url", server.url, "--project", "demo", "--source", source]);

const resx = `<?xml version="1.0" encoding="utf-8"?>
<root>
  <!-- The cart page -->
  <data name="cart.empty" xml:space="preserve">
    <value>Giỏ hàng chưa có gì</value>
  </data>
  <data name="old.key" xml:space="preserve">
    <value>Cũ</value>
  </data>
</root>
`;

describe("a repository with another format than JSON", () => {
  test.each([
    [
      "Resources/Strings.resx",
      "<root><data name='a'><value>A</value></data></root>",
      "resx",
      "Resources/Strings.{lang}.resx",
    ],
    [
      "res/values/strings.xml",
      '<resources><string name="a">A</string></resources>',
      "android-xml",
      "res/values-{lang}/strings.xml",
    ],
    [
      "en.lproj/Localizable.strings",
      '"a" = "A";',
      "ios-strings",
      "{lang}.lproj/Localizable.strings",
    ],
    ["texts.csv", "key,en,vi\na,A,B\n", "csv", "texts.csv"],
  ])("init reads the format of %s and knows where its languages go", async (...row) => {
    const [source, text, format, translations] = row;
    await workspace.write(source, text);

    expect((await init(source)).code).toBe(0);
    expect(JSON.parse((await workspace.read("tessera.config.json")) ?? "")).toMatchObject({
      format,
      source,
      translations,
    });
  });

  test("a pull changes only the texts that differ and keeps the comments of the file", async () => {
    await workspace.configure({
      url: server.url,
      format: "resx",
      source: "Strings.resx",
      translations: "Strings.{lang}.resx",
    });
    await workspace.write("Strings.vi.resx", resx);
    server.project.languages = ["vi"];
    server.keys = new Map([["cart.empty", "Your cart is empty"]]);
    server.translate("vi", "cart.empty", "Giỏ hàng trống", "approved");

    const first = await workspace.tessera(["pull"], env);
    expect(first.out).toContain("updated    Strings.vi.resx");
    const pulled = (await workspace.read("Strings.vi.resx")) ?? "";
    expect(pulled).toContain("<!-- The cart page -->");
    expect(pulled).toContain("<value>Giỏ hàng trống</value>");
    expect(pulled).not.toContain("old.key");

    const second = await workspace.tessera(["pull"], env);
    expect(second.out).toContain("unchanged  Strings.vi.resx");
  });

  test("one table is pushed and gets the translations of every language in one write", async () => {
    await workspace.write("texts.csv", "key,note,en,vi\ncart.empty,On the cart,Empty,\n");
    await init("texts.csv");
    expect((await workspace.tessera(["push"], env)).out).toContain("1 added");
    server.translate("vi", "cart.empty", "Trống", "approved");
    server.translate("ja", "cart.empty", "空です", "approved");

    const { out } = await workspace.tessera(["pull"], env);
    expect(out).toContain("updated    texts.csv");
    expect(out).toContain("Pulled translations of 2 languages from demo: 1 file changed.");
    const table = (await workspace.read("texts.csv")) ?? "";
    expect(table.split("\n")[1]).toBe("cart.empty,On the cart,Empty,Trống,空です");
  });

  test("a workbook travels whole, and comes back with its translations", async () => {
    const { data } = writeLanguages("xlsx", null, {
      sourceLang: "en",
      source: [{ name: "a", text: "A" }],
      languages: [{ lang: "vi", entries: [] }],
    });
    await workspace.write("texts.xlsx", data);
    await init("texts.xlsx");
    expect((await workspace.tessera(["push"], env)).out).toContain("1 added");
    expect(server.requests.at(-1)?.body).toHaveProperty("base64");
    server.translate("vi", "a", "Một", "approved");

    await workspace.tessera(["pull"], env);
    const file = await readFile(join(workspace.cwd, "texts.xlsx"));
    expect(fileAdapterFor("xlsx").read(file, { lang: "vi", sourceLang: "en" }).entries).toEqual([
      { name: "a", text: "Một" },
    ]);
  });

  test("a text the format cannot hold is named, and the others are written", async () => {
    await workspace.configure({
      url: server.url,
      format: "android-xml",
      source: "values/strings.xml",
      translations: "values-{lang}/strings.xml",
    });
    server.project.languages = ["vi"];
    server.keys = new Map([
      ["cart_empty", "Empty"],
      ["not a key!", "Hello"],
    ]);
    server.translate("vi", "cart_empty", "Trống", "approved");
    server.translate("vi", "not a key!", "Chào", "approved");

    const { code, err } = await workspace.tessera(["pull"], env);
    expect(code).toBe(0);
    expect(err).toMatch(/^warning: values-vi\/strings\.xml: not a key! \(vi\) /);
    expect(await workspace.read("values-vi/strings.xml")).toContain("Trống");
  });
});

const places: [FormatId, string, string][] = [
  ["android-xml", "res/values/strings.xml", "res/values-{lang}/strings.xml"],
  ["po", "po/messages.pot", "po/{lang}.po"],
  ["xliff", "src/locale/messages.xlf", "src/locale/messages.{lang}.xlf"],
  ["xcstrings", "Localizable.xcstrings", "Localizable.xcstrings"],
  ["yaml-rails", "config/en.yml", "config/{lang}.yml"],
];

test.each(places)(
  "%s: what a pull wrote reads back, and a second pull changes nothing",
  async (...row) => {
    const [format, source, translations] = row;
    await workspace.configure({ url: server.url, format, source, translations });
    server.project.languages = ["pt-BR"];
    server.keys = new Map([["cart_empty", "Your cart is empty"]]);
    server.translate("pt-BR", "cart_empty", "Seu carrinho está vazio", "approved");

    expect((await workspace.tessera(["pull"], env)).out).toContain("1 file changed");
    const lang = format === "android-xml" ? "pt-rBR" : "pt-BR";
    const data = await readFile(join(workspace.cwd, translations.replace("{lang}", lang)));
    const { entries } = fileAdapterFor(format).read(data, { lang: "pt-BR", sourceLang: "en" });
    expect(entries).toMatchObject([{ name: "cart_empty", text: "Seu carrinho está vazio" }]);
    expect((await workspace.tessera(["pull"], env)).out).toContain("0 files changed");
  },
);

test("several files go to their own namespaces", async () => {
  await workspace.configure({
    url: server.url,
    files: [
      { format: "json-flat", source: "en.json", translations: "{lang}.json" },
      {
        namespace: "android",
        format: "android-xml",
        source: "values/strings.xml",
        translations: "values-{lang}/strings.xml",
      },
    ],
  });
  await workspace.write("en.json", '{\n  "a": "A"\n}\n');
  await workspace.write("values/strings.xml", '<resources><string name="a">A</string></resources>');

  const { out } = await workspace.tessera(["push"], env);
  expect(out).toContain("Pushed en.json to demo: ");
  expect(out).toContain("Pushed values/strings.xml to demo (android): ");
  expect(server.requests.map(({ body }) => body)).toMatchObject([
    { namespace: "default", format: "json-flat" },
    { namespace: "android", format: "android-xml" },
  ]);

  const pulled = await workspace.tessera(["pull"], env);
  expect(pulled.out).toContain("4 files changed");
  const asked = server.requests.slice(3).map(({ path }) => path.split("/").at(-1));
  expect(asked.filter((path) => path?.includes("lang=en"))).toHaveLength(1);
});

test("a server that asks to wait gets the request again after that time", async () => {
  await workspace.configure({ url: server.url });
  server.limited = true;
  const waits: number[] = [];
  const answer = await workspace.tessera(["status"], env, async (milliseconds) => {
    waits.push(milliseconds);
    server.limited = waits.length < 2;
  });
  expect(answer.code).toBe(0);
  expect(waits).toEqual([30_000, 30_000]);
  expect(answer.err.split("\n")).toEqual([
    "Too many requests with this API key. Trying again in 30 seconds.",
    "Too many requests with this API key. Trying again in 30 seconds.",
  ]);
});
