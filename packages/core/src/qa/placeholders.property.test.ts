import * as fc from "fast-check";
import { expect, test } from "vitest";
import { blockingErrors, runChecks } from "./index";
import { extractPlaceholders, PLACEHOLDER_SYNTAXES, type PlaceholderSyntax } from "./placeholders";

const plainText = fc
  .array(fc.constantFrom(..."abcdefghijklmnopqrstuvwxyzăêôđÀ日本語 .,!?:;-#"), { maxLength: 12 })
  .map((characters) => characters.join(""));
const name = fc
  .tuple(
    fc.constantFrom(..."abcdefghijklmnopqrstuvwxyz"),
    fc.array(fc.constantFrom(..."abcdefghijklmnopqrstuvwxyzABC0123456789_"), { maxLength: 8 }),
  )
  .map(([first, rest]) => first + rest.join(""));

const single = name.map((value) => `{${value}}`);
const doubled = name.map((value) => `{{${value}}}`);
const printf = fc.constantFrom("%s", "%d", "%f", "%@", "%1$s", "%2$d", "%3$@");

const tokensFor: Record<Exclude<PlaceholderSyntax, "none">, fc.Arbitrary<string>> = {
  icu: single,
  json: fc.oneof(single, doubled, printf),
};

function sentence(token: fc.Arbitrary<string>) {
  return fc
    .tuple(plainText, fc.array(fc.tuple(token, plainText), { maxLength: 6 }))
    .map(([lead, parts]) => ({
      text: [lead, ...parts.flat()].join(" "),
      tokens: parts.map(([placeholder]) => placeholder),
    }));
}

for (const syntax of ["icu", "json"] as const) {
  test(`${syntax}: a sentence built from text and placeholders gives back exactly those placeholders`, async () => {
    await fc.assert(
      fc.property(sentence(tokensFor[syntax]), ({ text, tokens }) => {
        const found = extractPlaceholders(text, syntax);
        expect(found.map((placeholder) => placeholder.token)).toEqual(tokens);
        for (const placeholder of found) {
          expect(text.slice(placeholder.start, placeholder.end)).toBe(placeholder.token);
        }
      }),
    );
  });
}

test("a text compared with itself never has a blocking error", async () => {
  const anyText = fc.oneof(
    fc.string(),
    sentence(tokensFor.json).map((built) => built.text),
    fc.constantFrom(
      "{count, plural, one {# cup} other {# cups}}",
      "{count, plural, one {# cup}",
      "{a, select, x {y}}",
      "'{' {{ }} %% {",
    ),
  );
  await fc.assert(
    fc.property(anyText, fc.constantFrom(...PLACEHOLDER_SYNTAXES), (text, syntax) => {
      const checks = runChecks({ source: text, target: text, lang: "vi", glossary: [], syntax });
      expect(blockingErrors(checks)).toEqual([]);
    }),
  );
});
