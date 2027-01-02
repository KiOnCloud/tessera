import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { SyntaxKind } from "typescript/ast";
import { createParser } from "./check-comments.mjs";

/**
 * @typedef {import("typescript/ast").Node} Node
 * @typedef {Node & {
 *   text?: string,
 *   name?: Node & { text?: string },
 *   tagName?: Node & { text?: string },
 *   expression?: ShapedNode,
 *   initializer?: ShapedNode,
 *   left?: ShapedNode,
 *   right?: ShapedNode,
 *   operatorToken?: Node,
 *   whenTrue?: ShapedNode,
 *   whenFalse?: ShapedNode,
 *   head?: ShapedNode,
 *   literal?: ShapedNode,
 *   templateSpans?: ShapedNode[],
 *   arguments?: ShapedNode[],
 *   properties?: ShapedNode[],
 *   attributes?: ShapedNode,
 *   elements?: ShapedNode[],
 * }} ShapedNode
 * @typedef {{ line: number, text: string }} Literal
 * @typedef {{ line: number, key: string, missing: string[], unknown: string[] }} ValueProblem
 * @typedef {{ keys: string[], patterns: RegExp[] }} UsedKeys
 */

const scannedRoot = "apps/web/src";
const interfaceFolders = /^apps\/web\/src\/(?:components|hooks|routes\/(?!api\/))/;
const catalogueFile = "apps/web/src/i18n/en.json";
const scannedExtensions = /\.(?:ts|tsx)$/;
const skippedFiles = /(?:\.test\.tsx?|routeTree\.gen\.ts)$/;

const readNames = new Set([
  "aria-description",
  "aria-label",
  "aria-placeholder",
  "aria-roledescription",
  "aria-valuetext",
  "data-label",
  "title",
  "placeholder",
  "alt",
  "label",
  "hint",
  "heading",
  "summary",
  "message",
  "description",
  "note",
  "empty",
  "button",
  "confirm",
  "explains",
]);

const allowed = [
  { text: "Tessera", reason: "the product name is the same in every language" },
  {
    file: "apps/web/src/components/app/auth-greetings.tsx",
    reason: "the greetings show one sentence in six languages as a picture, hidden from readers",
  },
  {
    file: "apps/web/src/components/strings/language-name.ts",
    reason: "every language is called by its own name",
  },
];

const joining = new Set([
  SyntaxKind.BarBarToken,
  SyntaxKind.QuestionQuestionToken,
  SyntaxKind.AmpersandAmpersandToken,
  SyntaxKind.PlusToken,
]);
const wholeStrings = new Set([
  SyntaxKind.StringLiteral,
  SyntaxKind.NoSubstitutionTemplateLiteral,
  SyntaxKind.TemplateHead,
  SyntaxKind.TemplateMiddle,
  SyntaxKind.TemplateTail,
]);
const transparent = new Set([
  SyntaxKind.JsxExpression,
  SyntaxKind.ParenthesizedExpression,
  SyntaxKind.AsExpression,
  SyntaxKind.SatisfiesExpression,
]);

const hasLetter = (/** @type {string} */ text) => /\p{L}/u.test(text.replace(/&#?\w+;/g, ""));

/**
 * @param {string} text
 * @param {Node} node
 */
function lineOf(text, node) {
  const space = /^\s*/.exec(text.slice(node.pos, node.end))?.[0].length ?? 0;
  return text.slice(0, node.pos + space).split("\n").length;
}

/**
 * @param {ShapedNode | undefined} node
 * @returns {ShapedNode[]}
 */
function shownStrings(node) {
  if (node === undefined) return [];
  if (wholeStrings.has(node.kind)) return [node];
  if (transparent.has(node.kind)) return shownStrings(node.expression);
  if (node.kind === SyntaxKind.TemplateExpression) {
    return [
      ...shownStrings(node.head),
      ...(node.templateSpans ?? []).flatMap((span) => [
        ...shownStrings(span.expression),
        ...shownStrings(span.literal),
      ]),
    ];
  }
  if (node.kind === SyntaxKind.ConditionalExpression) {
    return [...shownStrings(node.whenTrue), ...shownStrings(node.whenFalse)];
  }
  if (node.kind === SyntaxKind.ArrayLiteralExpression) {
    return (node.elements ?? []).flatMap(shownStrings);
  }
  if (
    node.kind === SyntaxKind.CallExpression &&
    node.expression?.kind === SyntaxKind.PropertyAccessExpression
  ) {
    return shownStrings(node.expression.expression);
  }
  if (
    node.kind === SyntaxKind.BinaryExpression &&
    node.operatorToken !== undefined &&
    joining.has(node.operatorToken.kind)
  ) {
    return [...shownStrings(node.left), ...shownStrings(node.right)];
  }
  return [];
}

/**
 * @param {string} file
 * @param {string} text
 */
const isAllowed = (file, text) =>
  allowed.some(
    (entry) =>
      (entry.text === undefined || entry.text === text) &&
      (entry.file === undefined || entry.file === file),
  );

/**
 * @param {import("./check-comments.mjs").Parser} parser
 * @param {string} file
 * @param {string} text
 * @param {(node: ShapedNode) => void} visitor
 */
function walk(parser, file, text, visitor) {
  const parsed = parser.createSourceFile(resolve(file), text);
  const visit = (/** @type {Node} */ node) => {
    visitor(/** @type {ShapedNode} */ (node));
    node.forEachChild(visit);
  };
  visit(parsed.sourceFile);
  parsed.dispose?.();
}

/**
 * @param {import("./check-comments.mjs").Parser} parser
 * @param {string} file
 * @param {string} text
 * @returns {Literal[]}
 */
export function findLiteralText(parser, file, text) {
  /** @type {Literal[]} */
  const found = [];
  const isInterface = interfaceFolders.test(file);
  /** @type {Set<number>} */
  const seen = new Set();
  const report = (/** @type {ShapedNode} */ node) => {
    if (seen.has(node.end)) return;
    seen.add(node.end);
    const shown = (node.text ?? "").replace(/\s+/g, " ").trim();
    if (hasLetter(shown) && !isAllowed(file, shown)) {
      found.push({ line: lineOf(text, node), text: shown });
    }
  };
  walk(parser, file, text, (node) => {
    if (node.kind === SyntaxKind.JsxText) {
      report(node);
    } else if (node.kind === SyntaxKind.JsxElement || node.kind === SyntaxKind.JsxFragment) {
      node.forEachChild((child) => {
        if (child.kind !== SyntaxKind.JsxExpression) return;
        for (const literal of shownStrings(/** @type {ShapedNode} */ (child))) report(literal);
      });
    } else if (
      (node.kind === SyntaxKind.JsxAttribute ||
        (node.kind === SyntaxKind.PropertyAssignment && isInterface)) &&
      readNames.has(node.name?.text ?? "")
    ) {
      for (const literal of shownStrings(node.initializer)) {
        if (!isKeyOf(literal.text)) report(literal);
      }
    } else if (
      node.kind === SyntaxKind.NewExpression &&
      isInterface &&
      node.expression?.text === "Error"
    ) {
      for (const literal of shownStrings(node.arguments?.[0])) report(literal);
    } else if (
      node.kind === SyntaxKind.CallExpression &&
      node.expression?.expression?.text === "console"
    ) {
      for (const logged of (node.arguments ?? []).flatMap(shownStrings)) seen.add(logged.end);
    } else if (isInterface && wholeStrings.has(node.kind) && looksLikeSentence(node.text ?? "")) {
      report(node);
    }
  });
  return found;
}

const looksLikeSentence = (/** @type {string} */ text) => /^\s*\p{Lu}.*\s\p{L}/u.test(text);

/** @param {string | undefined} text */
const isKeyOf = (text) => /^[a-zA-Z]+(?:\.[\w-]+)+$/.test(text ?? "");

/**
 * @param {string} message
 * @returns {string[]}
 */
export function valueNames(message) {
  /** @type {Set<string>} */
  const names = new Set();
  let depth = 0;
  for (let at = 0; at < message.length; at++) {
    if (message[at] === "}") depth--;
    if (message[at] !== "{") continue;
    depth++;
    const name = /^\{\s*(\w+)\s*[,}]/.exec(message.slice(at))?.[1];
    if (depth % 2 === 1 && name !== undefined) names.add(name);
  }
  return [...names];
}

/**
 * @param {ShapedNode | undefined} node
 * @returns {string[] | null}
 */
function namesGiven(node) {
  if (node?.kind !== SyntaxKind.ObjectLiteralExpression) return null;
  const properties = node.properties ?? [];
  const named = properties.map((property) => property.name?.text);
  return named.every((name) => name !== undefined) ? /** @type {string[]} */ (named) : null;
}

/**
 * @param {import("./check-comments.mjs").Parser} parser
 * @param {string} file
 * @param {string} text
 * @param {Record<string, string>} catalogue
 * @returns {ValueProblem[]}
 */
export function findValueProblems(parser, file, text, catalogue) {
  /** @type {ValueProblem[]} */
  const problems = [];
  /**
   * @param {ShapedNode} at
   * @param {ShapedNode | undefined} keyNode
   * @param {ShapedNode | undefined} valuesNode
   */
  const compare = (at, keyNode, valuesNode) => {
    const key = keyNode?.kind === SyntaxKind.StringLiteral ? (keyNode.text ?? "") : "";
    const message = Object.hasOwn(catalogue, key) ? catalogue[key] : undefined;
    if (message === undefined) return;
    const given = valuesNode === undefined ? [] : namesGiven(valuesNode);
    const wanted = valueNames(message);
    if (given === null || (key.startsWith("field.") && wanted.length === 0)) return;
    const missing = wanted.filter((name) => !given.includes(name));
    const unknown = given.filter((name) => !wanted.includes(name));
    if (missing.length + unknown.length > 0) {
      problems.push({ line: lineOf(text, at), key, missing, unknown });
    }
  };
  walk(parser, file, text, (node) => {
    if (node.kind === SyntaxKind.CallExpression || node.kind === SyntaxKind.NewExpression) {
      const given = node.arguments ?? [];
      given.forEach((argument, index) => {
        compare(node, argument, given[index + 1]);
      });
    } else if (node.kind === SyntaxKind.ObjectLiteralExpression) {
      const property = (/** @type {string} */ name) =>
        node.properties?.find((candidate) => candidate.name?.text === name);
      const key = property("key");
      if (key !== undefined) {
        const values = property("values");
        if (values === undefined || values.initializer !== undefined) {
          compare(node, key.initializer, values?.initializer);
        }
      }
    } else if (node.tagName?.text === "RichText") {
      /** @type {Map<string | undefined, ShapedNode | undefined>} */
      const attributes = new Map(
        (node.attributes?.properties ?? []).map((attribute) => [
          attribute.name?.text,
          attribute.initializer,
        ]),
      );
      compare(node, attributes.get("id"), attributes.get("values")?.expression);
    }
  });
  return problems;
}

/**
 * @param {import("./check-comments.mjs").Parser} parser
 * @param {string} file
 * @param {string} text
 * @returns {UsedKeys}
 */
export function findUsedKeys(parser, file, text) {
  /** @type {string[]} */
  const keys = [];
  /** @type {RegExp[]} */
  const patterns = [];
  walk(parser, file, text, (node) => {
    if (node.kind === SyntaxKind.StringLiteral && isKeyOf(node.text)) keys.push(node.text ?? "");
    if (node.kind !== SyntaxKind.TemplateExpression) return;
    const head = node.head?.text ?? "";
    if (!/^[a-zA-Z]+\./.test(head)) return;
    const tails = (node.templateSpans ?? []).map((span) => span.literal?.text ?? "");
    patterns.push(
      new RegExp(
        `^${[head, ...tails].map((part) => part.replaceAll(".", "\\.")).join("[\\w.-]+")}$`,
      ),
    );
  });
  return { keys, patterns };
}

/**
 * @param {string[]} catalogueKeys
 * @param {UsedKeys} used
 * @returns {string[]}
 */
export function unusedKeys(catalogueKeys, used) {
  const named = new Set(used.keys);
  return catalogueKeys.filter(
    (key) => !named.has(key) && !used.patterns.some((pattern) => pattern.test(key)),
  );
}

function main() {
  const files = execFileSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", scannedRoot],
    { encoding: "utf8" },
  )
    .split("\0")
    .filter((file) => scannedExtensions.test(file) && !skippedFiles.test(file))
    .sort();
  /** @type {Record<string, string>} */
  const catalogue = JSON.parse(readFileSync(catalogueFile, "utf8"));
  const parser = createParser();
  /** @type {UsedKeys} */
  const used = { keys: [], patterns: [] };
  let literals = 0;
  let mismatches = 0;
  try {
    for (const file of files) {
      /** @type {string} */
      let text;
      try {
        text = readFileSync(file, "utf8");
      } catch {
        continue;
      }
      for (const literal of findLiteralText(parser, file, text)) {
        console.error(
          `FAIL ${file}:${literal.line} "${literal.text}" is written in one language only`,
        );
        literals++;
      }
      for (const problem of findValueProblems(parser, file, text, catalogue)) {
        const parts = [
          ...problem.missing.map((name) => `needs {${name}}`),
          ...problem.unknown.map((name) => `has no {${name}}`),
        ];
        console.error(`FAIL ${file}:${problem.line} "${problem.key}" ${parts.join(" and ")}`);
        mismatches++;
      }
      const { keys, patterns } = findUsedKeys(parser, file, text);
      used.keys.push(...keys);
      used.patterns.push(...patterns);
    }
  } finally {
    parser.close();
  }
  if (literals > 0) {
    console.error(
      "     fix: add a key with this text to apps/web/src/i18n/en.json and its translation to " +
        'vi.json, then write t("area.name") with const t = useText() from ~/hooks/use-text, or ' +
        "<RichText> for a sentence that contains an element",
    );
  }
  if (mismatches > 0) {
    console.error(
      "     fix: pass exactly the values that the message in apps/web/src/i18n/en.json names",
    );
  }
  const unused = unusedKeys(Object.keys(catalogue), used);
  for (const key of unused) console.error(`FAIL ${key} is in the catalogue and never used`);
  if (unused.length > 0) {
    console.error("     fix: delete the key from apps/web/src/i18n/en.json and vi.json");
  }
  if (literals + mismatches + unused.length > 0) process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
