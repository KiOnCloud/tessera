import * as fc from "fast-check";
import { afterAll, describe, expect, test } from "vitest";
import {
  createParser,
  findComments,
  findForbiddenComments,
  isAllowedComment,
} from "./check-comments.mjs";

const parser = createParser();
afterAll(() => {
  parser.close();
});

/**
 * @param {string} fileName
 * @param {string} text
 */
const forbidden = (fileName, text) =>
  findForbiddenComments(parser, fileName, text).map((comment) => comment.text);

describe("comments that are rejected", () => {
  test("a line comment explaining the code", () => {
    expect(forbidden("a.ts", "const total = 1; // add the tax later\n")).toEqual([
      "// add the tax later",
    ]);
  });

  test("a block comment and a doc comment", () => {
    const text = "/* legacy */\n/** Returns the total. */\nexport const total = 1;\n";
    expect(forbidden("a.ts", text)).toEqual(["/* legacy */", "/** Returns the total. */"]);
  });

  test("a comment inside a template substitution and a JSX expression", () => {
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the sample is source text, not a template
    const text = "const a = `x ${1 /* inner */} y`;\nconst b = <p>{/* hidden */}</p>;\n";
    expect(forbidden("a.tsx", text)).toEqual(["/* inner */", "/* hidden */"]);
  });

  test("a suppression without a reason", () => {
    expect(forbidden("a.ts", "// @ts-expect-error\nconst a: number = 'x';\n")).toEqual([
      "// @ts-expect-error",
    ]);
  });

  test("the reported line is where the comment starts", () => {
    const comments = findForbiddenComments(parser, "a.ts", "const a = 1;\n\n// third line\n");
    expect(comments).toEqual([{ line: 3, text: "// third line" }]);
  });
});

describe("comments that are allowed", () => {
  test("tool directives that carry a reason", () => {
    const text = [
      "// biome-ignore lint/suspicious/noConsole: the CLI prints its result",
      "console.log(1);",
      "// @ts-expect-error the vendor type omits this field",
      "const a: number = 'x';",
      '/// <reference types="vite/client" />',
      "",
    ].join("\n");
    expect(forbidden("a.ts", text)).toEqual([]);
  });

  test("a comment that links to the constraint it records", () => {
    expect(
      forbidden(
        "a.ts",
        "// D1 rejects BEGIN: https://developers.cloudflare.com/d1/\nconst a = 1;\n",
      ),
    ).toEqual([]);
  });

  test("isAllowedComment rejects a bare suppression and accepts a linked note", () => {
    expect(isAllowedComment("// biome-ignore lint/style/noNonNullAssertion")).toBe(false);
    expect(isAllowedComment("/* see https://example.com/issue/1 */")).toBe(true);
  });
});

describe("text that only looks like a comment", () => {
  test("slashes inside strings, templates, regular expressions and JSX text", () => {
    const text = [
      'const url = "http://example.com/a//b";',
      "const single = 'it // is /* not */ one';",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the sample is source text, not a template
      "const template = `a // b ${url} /* c */ d`;",
      "const expression = /[/*]+\\/\\//g;",
      'const element = <a title="x // y\\">see // this /* text */ don\'t</a>;',
      "",
    ].join("\n");
    expect(forbidden("a.tsx", text)).toEqual([]);
  });

  test("any string literal contains no comment", async () => {
    await fc.assert(
      fc.property(fc.string(), (value) => {
        const text = `export const value = ${JSON.stringify(value)};\n`;
        expect(findComments(parser, "a.ts", text)).toEqual([]);
      }),
      { numRuns: 200 },
    );
  });

  test("a line comment after any string literal is found exactly once", async () => {
    const noteText = fc.string().filter((note) => !/[\r\n\u2028\u2029]/.test(note));
    await fc.assert(
      fc.property(fc.string(), noteText, (value, note) => {
        const text = `export const value = ${JSON.stringify(value)}; //${note}\n`;
        expect(findComments(parser, "a.ts", text).map((comment) => comment.text)).toEqual([
          `//${note}`,
        ]);
      }),
      { numRuns: 200 },
    );
  });
});
