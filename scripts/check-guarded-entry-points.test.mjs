import { afterAll, describe, expect, test } from "vitest";
import { createParser } from "./check-comments.mjs";
import {
  comparePublicLists,
  findEntryPoints,
  parsePublicList,
} from "./check-guarded-entry-points.mjs";

const parser = createParser();
afterAll(() => {
  parser.close();
});

/** @param {string} text */
const scan = (text) => findEntryPoints(parser, "functions.ts", text);

describe("server functions", () => {
  test("a handler passed straight to createServerFn is reported by its export name", () => {
    const found = scan(
      'export const listSecrets = createServerFn({ method: "GET" }).handler(async () => []);\n',
    );
    expect(found.unguarded).toEqual([{ name: "listSecrets", line: 1 }]);
  });

  test("a handler behind a validator is still reported", () => {
    const found = scan(
      "export const rename = createServerFn()\n  .validator(parse)\n  .handler(async ({ data }) => data);\n",
    );
    expect(found.unguarded.map((entry) => entry.name)).toEqual(["rename"]);
  });

  test("a wrapper with another name does not count", () => {
    const found = scan("export const risky = createServerFn().handler(logged(async () => 1));\n");
    expect(found.unguarded.map((entry) => entry.name)).toEqual(["risky"]);
  });

  test("guarded handlers pass and are not public", () => {
    const found = scan(
      'export const invite = createServerFn().handler(guarded("member.invite", async () => 1));\n',
    );
    expect(found).toEqual({ unguarded: [], untyped: [], publicNames: [] });
  });

  test("a function about a project says that it needs one", () => {
    const withInput = (/** @type {string} */ input) =>
      scan(
        `export const save = createServerFn().validator((${input}) => input).handler(guardedProject("key.update", run));\n`,
      ).untyped;
    expect(withInput("input: unknown")).toEqual([{ name: "save", line: 1 }]);
    expect(withInput("input: ProjectInput")).toEqual([]);
  });

  test("publicFn handlers pass and are listed as public", () => {
    const found = scan(
      'export const signIn = createServerFn().handler(publicFn("visitors sign in", async () => 1));\n',
    );
    expect(found).toEqual({ unguarded: [], untyped: [], publicNames: ["signIn"] });
  });

  test("a .handler call on something else is ignored", () => {
    expect(scan("emitter.handler(() => 1);\n")).toEqual({
      unguarded: [],
      untyped: [],
      publicNames: [],
    });
  });
});

describe("server routes", () => {
  test("a bare method handler is reported by its method", () => {
    const found = scan(
      'export const Route = createFileRoute("/api/x")({ server: { handlers: { GET: async () => new Response(), POST: guardedProjectRoute("key.use", run) } } });\n',
    );
    expect(found.unguarded).toEqual([{ name: "GET", line: 1 }]);
  });

  test("a handler that checks a project API key is guarded and not public", () => {
    const found = scan(
      'export const Route = createFileRoute("/api/v1/x")({ server: { handlers: { GET: guardedKeyRoute("file.export", run), POST: keyRoute("file.import", run) } } });\n',
    );
    expect(found).toEqual({ unguarded: [{ name: "POST", line: 1 }], untyped: [], publicNames: [] });
  });

  test("publicRoute handlers are listed as public", () => {
    const found = scan(
      'export const Route = createFileRoute("/api/x")({ server: { handlers: { GET: publicRoute("uptime probe", run) } } });\n',
    );
    expect(found).toEqual({ unguarded: [], untyped: [], publicNames: ["GET"] });
  });
});

describe("the reviewed list of public entry points", () => {
  test("ignores blank lines and comment lines", () => {
    expect(parsePublicList("# reviewed\n\na.ts signIn\r\n")).toEqual(["a.ts signIn"]);
  });

  test("reports entries missing from either side", () => {
    expect(comparePublicLists(["a.ts signIn", "a.ts signUp"], ["a.ts signIn", "b.ts old"])).toEqual(
      { unreviewed: ["a.ts signUp"], stale: ["b.ts old"] },
    );
  });
});
