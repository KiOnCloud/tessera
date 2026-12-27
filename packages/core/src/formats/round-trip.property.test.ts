import * as fc from "fast-check";
import { expect, test } from "vitest";
import { arb } from "./arb";
import { jsonFlat } from "./json-flat";
import { jsonNested } from "./json-nested";
import { type JsonMember, type JsonNode, textNode } from "./json-text";
import type { Entry, FormatAdapter, Layout } from "./types";

const anyText = fc.string({ unit: "binary", maxLength: 16 });

const style = fc
  .record({
    indent: fc.constantFrom("", "  ", "    ", "\t"),
    finalNewline: fc.boolean(),
    bom: fc.boolean(),
    windows: fc.boolean(),
  })
  .map(({ windows, ...rest }) => ({
    ...rest,
    newline:
      windows && (rest.indent !== "" || rest.finalNewline) ? ("\r\n" as const) : ("\n" as const),
  }));

const plainLayout = style.map((given): Layout => ({ ...given, head: [], tail: [] }));

const flatEntries = fc.uniqueArray(fc.record({ name: anyText, text: anyText }), {
  selector: (entry) => entry.name,
  minLength: 1,
  maxLength: 12,
});

type Tree = [segment: string, value: string | Tree][];

const segment = anyText.filter((value) => !value.includes("."));

function tree(depth: number): fc.Arbitrary<Tree> {
  const value: fc.Arbitrary<string | Tree> =
    depth === 0 ? anyText : fc.oneof({ arbitrary: anyText, weight: 3 }, tree(depth - 1));
  return fc.uniqueArray(fc.tuple(segment, value), {
    selector: ([name]) => name,
    minLength: 1,
    maxLength: 4,
  });
}

function flattenTree(members: Tree, prefix = ""): Entry[] {
  return members.flatMap(([name, value]) =>
    typeof value === "string"
      ? [{ name: prefix + name, text: value }]
      : flattenTree(value, `${prefix}${name}.`),
  );
}

const nestedEntries = tree(3).map((members) => flattenTree(members));

function node(depth: number): fc.Arbitrary<JsonNode> {
  const scalar = fc.oneof(
    anyText.map(textNode),
    fc
      .constantFrom("0", "-12", "3.50", "1e3", "true", "false", "null")
      .map((raw): JsonNode => ({ type: "literal", raw })),
  );
  if (depth === 0) return scalar;
  return fc.oneof(
    { arbitrary: scalar, weight: 3 },
    fc
      .array(node(depth - 1), { maxLength: 3 })
      .map((items): JsonNode => ({ type: "array", items })),
    fc
      .array(fc.tuple(anyText, node(depth - 1)), { maxLength: 3 })
      .map((members): JsonNode => ({ type: "object", members })),
  );
}

const messageName = anyText.filter((value) => !value.startsWith("@"));
const attributes = fc.array(
  fc.tuple(
    anyText.filter((name) => name !== "description"),
    node(2),
  ),
  { maxLength: 3 },
);

const arbEntry = fc
  .record({
    name: messageName,
    text: anyText,
    described: fc.option(fc.tuple(anyText, fc.nat()), { nil: undefined }),
    meta: fc.option(attributes, { nil: undefined }),
  })
  .map(({ name, text, described, meta }): Entry => {
    if (meta === undefined) return { name, text };
    if (described === undefined) return { name, text, meta };
    const [context, position] = described;
    const at = position % (meta.length + 1);
    const description: JsonMember = ["description", textNode(context)];
    return { name, text, context, meta: [...meta.slice(0, at), description, ...meta.slice(at)] };
  });

const arbEntries = fc.uniqueArray(arbEntry, {
  selector: (entry) => entry.name,
  minLength: 1,
  maxLength: 8,
});

const globals = fc.array(
  fc.tuple(
    anyText.map((name) => `@@${name}`),
    node(1),
  ),
  { maxLength: 3 },
);

const arbLayout = fc
  .tuple(style, globals, globals)
  .map(([given, head, tail]): Layout => ({ ...given, head, tail }));

const cases: [string, FormatAdapter, fc.Arbitrary<Entry[]>, fc.Arbitrary<Layout>][] = [
  ["flat JSON", jsonFlat, flatEntries, plainLayout],
  ["nested JSON", jsonNested, nestedEntries, plainLayout],
  ["ARB", arb, arbEntries, arbLayout],
];

test.each(cases)(
  "%s: any entries written with any layout are read back as the same entries and layout",
  async (_name, adapter, entries, layout) => {
    await fc.assert(
      fc.property(entries, layout, (givenEntries, givenLayout) => {
        const written = adapter.serialize(givenEntries, givenLayout);
        expect(adapter.parse(written)).toEqual({ entries: givenEntries, layout: givenLayout });
      }),
    );
  },
);
