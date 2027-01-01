import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { type StandIn, startStandIn } from "../../test/stand-in-server";
import { makeWorkspace, type Workspace } from "../../test/workspace";

const source =
  '{\n  "cart.empty": "Your cart is empty",\n  "home.greeting": "Hello, {{name}}"\n}\n';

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

describe("tessera init", () => {
  test("writes the config from the flags and reads the format from the source file", async () => {
    await workspace.write("locales/en.json", source);

    const { code, out } = await workspace.tessera([
      "init",
      "--url",
      "https://tessera.example.com/",
      "--project",
      "demo",
      "--source",
      "locales\\en.json",
    ]);

    expect(code).toBe(0);
    expect(JSON.parse((await workspace.read("tessera.config.json")) ?? "")).toEqual({
      url: "https://tessera.example.com",
      project: "demo",
      format: "json-flat",
      source: "locales/en.json",
      translations: "locales/{lang}.json",
    });
    expect(out).toContain("Next: set TESSERA_API_KEY");
    expect(server.requests).toEqual([]);
  });

  test("an ARB source gets the file names Flutter expects", async () => {
    await workspace.write("lib/l10n/app_en.arb", '{\n  "@@locale": "en",\n  "title": "Shop"\n}\n');

    await workspace.tessera([
      "init",
      "--url",
      server.url,
      "--project",
      "demo",
      "--source",
      "lib/l10n/app_en.arb",
    ]);

    expect(JSON.parse((await workspace.read("tessera.config.json")) ?? "")).toMatchObject({
      format: "arb",
      translations: "lib/l10n/app_{lang}.arb",
    });
  });

  test("keeps an existing config unless forced, and never stores the key", async () => {
    await workspace.configure({ url: server.url });
    const flags = ["--url", server.url, "--project", "other", "--source", "en.json"];

    const kept = await workspace.tessera(["init", ...flags, "--format", "json-nested"], env);
    expect(kept.code).toBe(1);
    expect(kept.err).toContain("tessera.config.json already exists");

    const forced = await workspace.tessera(
      [
        "init",
        ...flags,
        "--format",
        "json-nested",
        "--force",
        "--translations",
        "i18n/{lang}.json",
      ],
      env,
    );
    expect(forced.code).toBe(0);
    const written = (await workspace.read("tessera.config.json")) ?? "";
    expect(JSON.parse(written)).toMatchObject({
      project: "other",
      translations: "i18n/{lang}.json",
    });
    expect(written).not.toContain(server.key);
  });

  test("says which flag is missing, and asks for the format when there is no file to read it from", async () => {
    const noProject = await workspace.tessera(["init", "--url", server.url]);
    expect(noProject.code).toBe(2);
    expect(noProject.err).toContain("tessera init needs --project");

    const noFile = await workspace.tessera([
      "init",
      "--url",
      server.url,
      "--project",
      "demo",
      "--source",
      "locales/en.json",
    ]);
    expect(noFile.code).toBe(2);
    expect(noFile.err).toContain("Pass --format with one of: json-flat, json-nested, arb");
    expect(await workspace.read("tessera.config.json")).toBeNull();
  });
});

describe("tessera push", () => {
  beforeEach(async () => {
    await workspace.configure({ url: server.url });
    await workspace.write("locales/en.json", source);
  });

  test("a dry run lists new, changed and removed keys and writes nothing", async () => {
    server.keys = new Map([
      ["home.greeting", "Hello {{name}}"],
      ["old.key", "Old"],
    ]);

    const { code, out } = await workspace.tessera(["push", "--dry-run"], env);

    expect(code).toBe(0);
    expect(out.split("\n")).toEqual([
      "Dry run: nothing was written to demo.",
      "New keys (1):",
      "  + cart.empty",
      "Changed source text (1):",
      "  ~ home.greeting",
      "Keys no longer in the file (1):",
      "  - old.key",
      "  They stay in the project. Pass --delete-removed to delete them.",
      "0 keys are unchanged.",
    ]);
    expect([...server.keys.keys()]).toEqual(["home.greeting", "old.key"]);
    expect(server.requests).toMatchObject([
      { method: "POST", path: "/api/v1/projects/demo/import?dryRun=1" },
    ]);
  });

  test("a push sends the file as it is on disk and reports what changed", async () => {
    server.keys = new Map([["home.greeting", "Hello {{name}}"]]);
    server.translate("vi", "home.greeting", "Xin chào {{name}}", "approved");

    const { code, out } = await workspace.tessera(["push"], env);

    expect(code).toBe(0);
    expect(out.split("\n")).toEqual([
      "Pushed locales/en.json to demo: 1 added, 1 changed, 0 deleted.",
      "1 translation was sent back to review because the source text changed.",
    ]);
    expect(server.requests).toEqual([
      {
        method: "POST",
        path: "/api/v1/projects/demo/import",
        authorization: `Bearer ${server.key}`,
        body: {
          kind: "source",
          filename: "en.json",
          text: source,
          format: "json-flat",
          namespace: "default",
          deleteRemoved: false,
        },
      },
    ]);
    expect([...server.keys]).toEqual([
      ["cart.empty", "Your cart is empty"],
      ["home.greeting", "Hello, {{name}}"],
    ]);
  });

  test("removed keys are deleted only when asked", async () => {
    server.keys = new Map([["old.key", "Old"]]);

    await workspace.tessera(["push"], env);
    expect(server.keys.has("old.key")).toBe(true);

    const { out } = await workspace.tessera(["push", "--delete-removed"], env);
    expect(out).toContain("0 added, 0 changed, 1 deleted.");
    expect(server.keys.has("old.key")).toBe(false);
  });

  test("a file that cannot be read as the project's format stops before any request", async () => {
    await workspace.write("locales/en.json", '{ "a": "one", "a": "two" }');

    const { code, err } = await workspace.tessera(["push"], env);

    expect(code).toBe(1);
    expect(err).toBe(
      'error: locales/en.json: The key "a" appears more than once. Keep one of them and import again.',
    );
    expect(server.requests).toEqual([]);
  });

  test("a source string the checks cannot read is warned about and still pushed", async () => {
    await workspace.write("locales/en.json", '{ "count": "{count, plural, one {# item}}" }\n');

    const { code, err } = await workspace.tessera(["push"], env);

    expect(code).toBe(0);
    expect(err).toContain('warning: count: Every plural or select needs an "other" branch.');
    expect(server.keys.has("count")).toBe(true);
  });

  test("a missing source file, a missing config and a missing key each say what to do", async () => {
    const noKey = await workspace.tessera(["push"]);
    expect(noKey).toMatchObject({ code: 1 });
    expect(noKey.err).toContain(
      "Run tessera login, or set TESSERA_API_KEY to an API key of the project.",
    );

    await workspace.configure({ url: server.url, source: "locales/missing.json" });
    const noFile = await workspace.tessera(["push"], env);
    expect(noFile.err).toBe(
      'error: The source file locales/missing.json does not exist. Check "source" in tessera.config.json.',
    );

    const elsewhere = await makeWorkspace();
    const noConfig = await elsewhere.tessera(["push"], env);
    await elsewhere.remove();
    expect(noConfig.err).toContain("There is no tessera.config.json in this directory.");
    expect(server.requests).toEqual([]);
  });
});

describe("tessera pull", () => {
  beforeEach(async () => {
    await workspace.configure({ url: server.url, translations: "locales/{lang}/app.json" });
    server.keys = new Map([
      ["cart.empty", "Your cart is empty"],
      ["home.greeting", "Hello, {{name}}"],
    ]);
    server.translate("vi", "cart.empty", "Giỏ hàng trống", "approved");
    server.translate("vi", "home.greeting", "Xin chào, {{name}}", "review");
  });

  test("writes one file per language where the pattern says, creating directories", async () => {
    const { code, out } = await workspace.tessera(["pull"], env);

    expect(code).toBe(0);
    expect(out.split("\n")).toEqual([
      "created    locales/vi/app.json",
      "created    locales/ja/app.json",
      "Pulled translations of 2 languages from demo: 2 files changed.",
    ]);
    expect(await workspace.read("locales/vi/app.json")).toBe(
      '{\n  "cart.empty": "Giỏ hàng trống",\n  "home.greeting": "Xin chào, {{name}}"\n}\n',
    );
    expect(await workspace.read("locales/ja/app.json")).toBe("{}\n");
  });

  test("with --approved-only a translation still in review stays out of the file", async () => {
    await workspace.tessera(["pull", "--approved-only"], env);

    expect(await workspace.read("locales/vi/app.json")).toBe(
      '{\n  "cart.empty": "Giỏ hàng trống"\n}\n',
    );
    expect(server.requests.map((request) => request.path)).toEqual([
      "/api/v1/projects/demo/status",
      "/api/v1/projects/demo/export?lang=vi&namespace=default&approvedOnly=1&format=json-flat",
      "/api/v1/projects/demo/export?lang=ja&namespace=default&approvedOnly=1&format=json-flat",
    ]);
  });

  test("a second pull touches only the files whose translations changed", async () => {
    await workspace.tessera(["pull"], env);
    server.translate("ja", "cart.empty", "カートは空です", "approved");

    const { out } = await workspace.tessera(["pull"], env);

    expect(out.split("\n")).toEqual([
      "unchanged  locales/vi/app.json",
      "updated    locales/ja/app.json",
      "Pulled translations of 2 languages from demo: 1 file changed.",
    ]);
  });

  test("--url points the same config at another server", async () => {
    await workspace.configure({ url: "http://127.0.0.1:9", translations: "{lang}.json" });

    const { code } = await workspace.tessera(["pull", "--url", server.url], env);

    expect(code).toBe(0);
    expect(await workspace.read("vi.json")).toContain("Giỏ hàng trống");
  });
});

describe("tessera status", () => {
  beforeEach(async () => {
    await workspace.configure({ url: server.url });
    server.keys = new Map([
      ["cart.empty", "Your cart is empty"],
      ["home.greeting", "Hello, {{name}}"],
    ]);
    server.translate("vi", "cart.empty", "Giỏ hàng trống", "approved");
    server.translate("vi", "home.greeting", "Xin chào, {{name}}", "approved");
    server.translate("ja", "cart.empty", "カートは空です", "review");
  });

  test("shows what is approved, in review and missing for each language", async () => {
    const { code, out, err } = await workspace.tessera(["status"], env);

    expect(code).toBe(0);
    expect(err).toBe("");
    expect(out.split("\n")).toEqual([
      "Demo (demo): 2 keys, source en",
      "  vi  100%  2 approved, 0 in review, 0 missing",
      "  ja    0%  0 approved, 1 in review, 1 missing",
    ]);
  });

  test("--fail-under exits 1 while a language is below the percentage, and 0 once it is not", async () => {
    const behind = await workspace.tessera(["status", "--fail-under", "100"], env);
    expect(behind.code).toBe(1);
    expect(behind.err).toBe("ja is 0% approved, under the required 100%.");

    server.translate("ja", "cart.empty", "カートは空です", "approved");
    const half = await workspace.tessera(["status", "--fail-under", "50"], env);
    expect(half.code).toBe(0);

    server.translate("ja", "home.greeting", "こんにちは、{{name}}", "approved");
    const done = await workspace.tessera(["status", "--fail-under", "100"], env);
    expect(done).toMatchObject({ code: 0, err: "" });
  });

  test("199 of 200 approved is not 100%", async () => {
    server.keys = new Map(Array.from({ length: 200 }, (_, index) => [`key.${index}`, "Text"]));
    for (const name of [...server.keys.keys()].slice(1)) {
      server.translate("vi", name, "Chữ", "approved");
      server.translate("ja", name, "テキスト", "approved");
    }

    const { code, out } = await workspace.tessera(["status", "--fail-under", "100"], env);

    expect(code).toBe(1);
    expect(out).toContain("vi   99%  199 approved, 0 in review, 1 missing");
  });

  test("a threshold that is not a percentage is a usage error", async () => {
    const { code, err } = await workspace.tessera(["status", "--fail-under", "all"], env);

    expect(code).toBe(2);
    expect(err).toContain('--fail-under takes a percentage from 0 to 100. Got "all".');
    expect(server.requests).toEqual([]);
  });
});

describe("what the server refuses", () => {
  beforeEach(async () => {
    await workspace.configure({ url: server.url });
    await workspace.write("locales/en.json", source);
  });

  test("a wrong key, another project and too many requests each end with the reason", async () => {
    const wrongKey = await workspace.tessera(["status"], { TESSERA_API_KEY: "tsr_wrong" });
    expect(wrongKey).toMatchObject({
      code: 1,
      err: "error: This API key is not valid. It may have been revoked. Create a key in the project's Settings and set TESSERA_API_KEY to it.",
    });

    await workspace.configure({ url: server.url, project: "other" });
    const otherProject = await workspace.tessera(["push"], env);
    expect(otherProject.err).toBe(
      'error: This API key belongs to another project. Check "project" in tessera.config.json: a key works for the one project it was created in.',
    );

    server.limited = true;
    const limited = await workspace.tessera(["pull"], env);
    expect(limited.code).toBe(1);
    expect(limited.err).toContain(
      "error: Too many requests with this API key. Try again in 30 seconds.",
    );
    expect(server.keys.size).toBe(0);
  });

  test("an address with nothing behind it, or with another site, is named as the thing to check", async () => {
    await server.close();
    const gone = await workspace.tessera(["status"], env);
    expect(gone).toMatchObject({ code: 1 });
    expect(gone.err).toContain(`Could not reach ${server.url} (no connection).`);

    const other = createServer((_, response) => {
      response.writeHead(200, { "content-type": "text/html" });
      response.end("<html>hello</html>");
    });
    await new Promise<void>((resolve) => other.listen(0, "127.0.0.1", resolve));
    const address = `http://127.0.0.1:${(other.address() as AddressInfo).port}`;
    const html = await workspace.tessera(["status", "--url", address], env);
    await new Promise((resolve) => other.close(resolve));
    server = await startStandIn();

    expect(html.err).toBe(
      `error: ${address} answered 200, but not as a Tessera server. Check "url" in tessera.config.json or pass --url.`,
    );
  });
});

describe("the command line", () => {
  test("help lists the four commands and where the key comes from", async () => {
    const { code, out } = await workspace.tessera(["--help"]);

    expect(code).toBe(0);
    for (const word of ["init", "push", "pull", "status", "--fail-under", "TESSERA_API_KEY"]) {
      expect(out).toContain(word);
    }
  });

  test("no command, an unknown command and an unknown option are usage errors", async () => {
    await workspace.configure({ url: server.url });

    expect(await workspace.tessera([])).toMatchObject({ code: 2 });
    const unknown = await workspace.tessera(["sync"], env);
    expect(unknown.code).toBe(2);
    expect(unknown.err).toContain('"sync" is not a tessera command.');
    const option = await workspace.tessera(["push", "--dryrun"], env);
    expect(option.code).toBe(2);
    expect(option.err).toContain("--dryrun");
    expect(server.requests).toEqual([]);
  });
});
