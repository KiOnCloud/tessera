import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { SyntaxKind } from "typescript/ast";
import { createParser } from "./check-comments.mjs";

/**
 * @typedef {import("typescript/ast").Node} Node
 * @typedef {{ name: string, line: number }} Unguarded
 * @typedef {{ unguarded: Unguarded[], untyped: Unguarded[], publicNames: string[] }} EntryPoints
 */

const scannedRoot = "apps/web/src";
const scannedExtensions = /\.(?:ts|tsx)$/;
const skippedFiles = /(?:\.test\.tsx?|routeTree\.gen\.ts)$/;
const functionWrappers = new Set(["guarded", "guardedProject", "guardedAddress", "publicFn"]);
const routeWrappers = new Set([
  "guardedProjectRoute",
  "guardedKeyRoute",
  "guardedCallerRoute",
  "guardedAgentRoute",
  "publicRoute",
]);
const publicWrappers = new Set(["publicFn", "publicRoute"]);

/**
 * @param {Node | undefined} node
 * @returns {string | undefined}
 */
function calledName(node) {
  if (node?.kind !== SyntaxKind.CallExpression) return undefined;
  const callee = /** @type {{ expression: Node & { text?: string } }} */ (
    /** @type {unknown} */ (node)
  ).expression;
  return callee.kind === SyntaxKind.Identifier ? callee.text : undefined;
}

/**
 * @param {Node} node
 * @returns {boolean}
 */
function startsFromCreateServerFn(node) {
  /** @type {(Node & { expression?: Node, text?: string }) | undefined} */
  let current = node;
  while (current) {
    if (current.kind === SyntaxKind.Identifier) return current.text === "createServerFn";
    current = current.expression;
  }
  return false;
}

/**
 * @param {import("./check-comments.mjs").Parser} parser
 * @param {string} fileName
 * @param {string} text
 * @returns {EntryPoints}
 */
export function findEntryPoints(parser, fileName, text) {
  const parsed = parser.createSourceFile(resolve(fileName), text);
  /** @type {Unguarded[]} */
  const unguarded = [];
  /** @type {Unguarded[]} */
  const untyped = [];
  /** @type {string[]} */
  const publicNames = [];
  const lineOf = (/** @type {Node} */ node) => text.slice(0, node.end).split("\n").length;

  /**
   * @param {Node | undefined} wrapped
   * @param {Set<string>} wrappers
   * @param {string} name
   * @param {Node} at
   */
  const record = (wrapped, wrappers, name, at) => {
    const wrapper = calledName(wrapped);
    if (wrapper === undefined || !wrappers.has(wrapper)) {
      unguarded.push({ name, line: lineOf(at) });
    } else if (publicWrappers.has(wrapper)) {
      publicNames.push(name);
    }
  };

  /**
   * @param {Node} node
   * @param {string} owner
   */
  const visit = (node, owner) => {
    const shaped =
      /** @type {Node & { name?: Node & { text?: string }, expression?: Node & { name?: { text?: string }, expression?: Node }, arguments?: Node[], initializer?: Node & { properties?: Array<Node & { name?: { text?: string }, initializer?: Node }> } }} */ (
        node
      );
    let currentOwner = owner;
    if (node.kind === SyntaxKind.VariableDeclaration && shaped.name?.text) {
      currentOwner = shaped.name.text;
    }
    if (
      node.kind === SyntaxKind.CallExpression &&
      shaped.expression?.kind === SyntaxKind.PropertyAccessExpression &&
      shaped.expression.name?.text === "handler" &&
      shaped.expression.expression &&
      startsFromCreateServerFn(shaped.expression.expression)
    ) {
      record(shaped.arguments?.[0], functionWrappers, currentOwner, node);
      const before = text.slice(node.pos, shaped.expression.end);
      if (
        calledName(shaped.arguments?.[0]) === "guardedProject" &&
        /\.validator\(\s*\(\s*\w+(?:\s*:\s*unknown)?\s*\)/.test(before)
      ) {
        untyped.push({ name: currentOwner, line: lineOf(node) });
      }
    }
    if (
      node.kind === SyntaxKind.PropertyAssignment &&
      shaped.name?.text === "handlers" &&
      shaped.initializer?.kind === SyntaxKind.ObjectLiteralExpression
    ) {
      for (const property of shaped.initializer.properties ?? []) {
        record(property.initializer, routeWrappers, property.name?.text ?? "handler", property);
      }
    }
    node.forEachChild((child) => visit(child, currentOwner));
  };
  visit(parsed.sourceFile, "anonymous");
  parsed.dispose?.();
  return { unguarded, untyped, publicNames };
}

/**
 * @param {string} text
 * @returns {string[]}
 */
export function parsePublicList(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"));
}

/**
 * @param {string[]} found
 * @param {string[]} reviewed
 * @returns {{ unreviewed: string[], stale: string[] }}
 */
export function comparePublicLists(found, reviewed) {
  return {
    unreviewed: found.filter((entry) => !reviewed.includes(entry)),
    stale: reviewed.filter((entry) => !found.includes(entry)),
  };
}

function main() {
  const scriptsDir = dirname(fileURLToPath(import.meta.url));
  const files = execFileSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", scannedRoot],
    { encoding: "utf8" },
  )
    .split("\0")
    .filter((file) => scannedExtensions.test(file) && !skippedFiles.test(file))
    .sort();
  const parser = createParser();
  /** @type {string[]} */
  const found = [];
  let failures = 0;
  let untyped = 0;
  try {
    for (const file of files) {
      /** @type {string} */
      let text;
      try {
        text = readFileSync(file, "utf8");
      } catch {
        continue;
      }
      const entryPoints = findEntryPoints(parser, file, text);
      for (const entry of entryPoints.unguarded) {
        console.error(`FAIL ${file}:${entry.line} ${entry.name} runs without a permission check`);
        failures++;
      }
      for (const entry of entryPoints.untyped) {
        console.error(`FAIL ${file}:${entry.line} ${entry.name} can be called without a project`);
        untyped++;
      }
      found.push(...entryPoints.publicNames.map((name) => `${file} ${name}`));
    }
  } finally {
    parser.close();
  }
  if (failures > 0) {
    console.error(
      '     fix: wrap the handler as .handler(guarded("<action>", ...)) with an action from ' +
        "apps/web/src/server/authz.ts, or guardedProject for one about a project; guardedProjectRoute " +
        "for a server route a signed-in person calls, " +
        "or guardedKeyRoute for one called with a project API key; use publicFn or " +
        "publicRoute with a reason only when visitors who are not signed in must reach it",
    );
  }
  if (untyped > 0) {
    console.error(
      "     fix: type the validator's input as ProjectInput from apps/web/src/server/input.ts, so " +
        "that a caller that leaves out the slug does not compile",
    );
  }
  const { unreviewed, stale } = comparePublicLists(
    found,
    parsePublicList(readFileSync(join(scriptsDir, "public-entry-points.txt"), "utf8")),
  );
  for (const entry of unreviewed) {
    console.error(`FAIL ${entry} is reachable without signing in and is not on the reviewed list`);
  }
  for (const entry of stale) {
    console.error(`FAIL ${entry} is on the reviewed list but no longer exists as a public entry`);
  }
  if (unreviewed.length + stale.length > 0) {
    console.error(
      "     fix: guard the handler if it should need a session; otherwise update " +
        "scripts/public-entry-points.txt in the same change so the reviewer sees it",
    );
  }
  if (failures + untyped + unreviewed.length + stale.length > 0) {
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
