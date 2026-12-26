import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { SyntaxKind } from "typescript/ast";
import { createScanner, skipTrivia } from "typescript/ast/scanner";
import { API } from "typescript/sync";

/**
 * @typedef {{ line: number, text: string }} Comment
 * @typedef {{ sourceFile: import("typescript/ast").SourceFile, dispose?: () => unknown }} ParsedFile
 * @typedef {{ createSourceFile: (fileName: string, text: string) => ParsedFile, close: () => unknown }} Parser
 */

const scannedRoots = ["apps", "packages"];
const scannedExtensions = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const generatedFiles = /(?:^|\/)(?:routeTree\.gen\.ts|worker-configuration\.d\.ts)$/;

const literalKinds = new Set([
  SyntaxKind.StringLiteral,
  SyntaxKind.RegularExpressionLiteral,
  SyntaxKind.NoSubstitutionTemplateLiteral,
  SyntaxKind.TemplateHead,
  SyntaxKind.TemplateMiddle,
  SyntaxKind.TemplateTail,
]);
const jsxTextKinds = new Set([SyntaxKind.JsxText, SyntaxKind.JsxTextAllWhiteSpaces]);

const toolDirectives = [
  /^\/\/\s*biome-ignore\s+\S+:\s*\S/,
  /^\/\*\*?\s*biome-ignore(?:-all|-start|-end)?\s+\S+:\s*\S/,
  /^\/\/\s*@ts-expect-error\s+\S/,
  /^\/\/\/\s*<reference\s/,
];
const containsUrl = /https?:\/\/\S+/;

/** @returns {Parser} */
export function createParser() {
  return new API();
}

/**
 * @param {string} commentText
 * @returns {boolean}
 */
export function isAllowedComment(commentText) {
  return (
    containsUrl.test(commentText) || toolDirectives.some((directive) => directive.test(commentText))
  );
}

/**
 * @param {import("typescript/ast").SourceFile} sourceFile
 * @param {string} text
 * @returns {Array<[number, number]>}
 */
function literalRanges(sourceFile, text) {
  /** @type {Array<[number, number]>} */
  const ranges = [];
  /** @param {import("typescript/ast").Node} node */
  const visit = (node) => {
    if (jsxTextKinds.has(node.kind)) {
      ranges.push([node.pos, node.end]);
    } else if (literalKinds.has(node.kind)) {
      ranges.push([skipTrivia(text, node.pos), node.end]);
    }
    node.forEachChild(visit);
  };
  visit(sourceFile);
  return ranges.filter(([start, end]) => end > start).sort((a, b) => a[0] - b[0]);
}

/**
 * @param {Parser} parser
 * @param {string} fileName
 * @param {string} text
 * @returns {Comment[]}
 */
export function findComments(parser, fileName, text) {
  const parsed = parser.createSourceFile(resolve(fileName), text);
  const ranges = literalRanges(parsed.sourceFile, text);
  parsed.dispose?.();

  /** @type {Comment[]} */
  const comments = [];
  const scanner = createScanner(false, undefined, text);
  let nextRange = 0;
  let line = 1;
  let lineScannedUpTo = 0;

  /** @param {number} position */
  const lineAt = (position) => {
    for (; lineScannedUpTo < position; lineScannedUpTo++) {
      if (text.charCodeAt(lineScannedUpTo) === 10) line++;
    }
    return line;
  };

  for (let kind = scanner.scan(); kind !== SyntaxKind.EndOfFile; kind = scanner.scan()) {
    const start = scanner.getTokenStart();
    while (
      nextRange < ranges.length &&
      /** @type {[number, number]} */ (ranges[nextRange])[1] <= start
    ) {
      nextRange++;
    }
    const range = ranges[nextRange];
    if (range && range[0] <= start) {
      scanner.resetTokenState(range[1]);
      continue;
    }
    if (kind === SyntaxKind.SingleLineCommentTrivia || kind === SyntaxKind.MultiLineCommentTrivia) {
      comments.push({ line: lineAt(start), text: text.slice(start, scanner.getTokenEnd()) });
    }
  }
  return comments;
}

/**
 * @param {Parser} parser
 * @param {string} fileName
 * @param {string} text
 * @returns {Comment[]}
 */
export function findForbiddenComments(parser, fileName, text) {
  return findComments(parser, fileName, text).filter((comment) => !isAllowedComment(comment.text));
}

/** @returns {string[]} */
function listSourceFiles() {
  const listed = execFileSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", ...scannedRoots],
    { encoding: "utf8" },
  );
  return listed
    .split("\0")
    .filter((file) => scannedExtensions.test(file) && !generatedFiles.test(file))
    .sort();
}

function main() {
  const files = listSourceFiles();
  const parser = createParser();
  let failures = 0;
  try {
    for (const file of files) {
      /** @type {string} */
      let text;
      try {
        text = readFileSync(file, "utf8");
      } catch {
        continue;
      }
      for (const comment of findForbiddenComments(parser, file, text)) {
        const firstLine = comment.text.split("\n")[0] ?? "";
        console.error(`FAIL ${file}:${comment.line} comment: ${firstLine.trim().slice(0, 80)}`);
        failures++;
      }
    }
  } finally {
    parser.close();
  }
  if (failures > 0) {
    console.error(
      "     fix: delete the comment and put the intent in a name, a type or a test; " +
        "keep a comment only for a constraint the code cannot show, with a URL to the source",
    );
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
