import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/**
 * @typedef {{ r: number, g: number, b: number, a: number }} Color
 * @typedef {{ what: string, text: string[], on: string[] }} Pair
 * @typedef {{ what: string, ratio: number }} Problem
 */

export const MINIMUM_RATIO = 4.5;
const tokensFile = "apps/web/src/styles/tokens.css";
const languageToken = /^--color-language-\d+$/;

/** @type {Pair[]} */
const fixedPairs = [
  { what: "missing tile label", text: ["--color-text-muted"], on: ["--color-bg"] },
  { what: "source card key and context", text: ["--color-text-muted"], on: ["--color-surface"] },
  { what: "source card text", text: ["--color-text"], on: ["--color-surface"] },
  {
    what: "placeholder in a source card",
    text: ["--color-text"],
    on: ["--color-mark-on-dark", "--color-surface"],
  },
  { what: "chosen status filter", text: ["--color-bg"], on: ["--color-text"] },
  { what: "other status filters", text: ["--color-text-muted"], on: ["--color-surface"] },
  { what: "language chip that is off", text: ["--color-text-muted"], on: ["--color-bg"] },
  { what: "language chip that is on", text: ["--color-text"], on: ["--color-surface-raised"] },
  { what: "check that passes", text: ["--color-text-soft"], on: ["--color-surface"] },
  { what: "check that fails", text: ["--color-danger"], on: ["--color-surface"] },
  { what: "AI drafting progress and summary", text: ["--color-text-soft"], on: ["--color-bg"] },
  { what: "reason an AI draft was not saved", text: ["--color-danger"], on: ["--color-bg"] },
];

/** @type {Pair[]} */
const dimmablePairs = [
  { what: "missing tile label", text: ["--color-text-muted"], on: ["--color-bg"] },
  { what: "reason an AI draft was not saved", text: ["--color-danger"], on: ["--color-bg"] },
];

/**
 * @param {string} language
 * @returns {Pair[]}
 */
const languagePairs = (language) => [
  { what: `review tile label in ${language}`, text: [language], on: ["--color-surface"] },
  { what: `review tile text beside ${language}`, text: ["--color-text"], on: ["--color-surface"] },
  {
    what: `placeholder in a review tile beside ${language}`,
    text: ["--color-text"],
    on: ["--color-mark-on-dark", "--color-surface"],
  },
  { what: `approved tile text on ${language}`, text: ["--color-bg"], on: [language] },
  {
    what: `approved tile label on ${language}`,
    text: ["--color-on-language-muted", language],
    on: [language],
  },
  {
    what: `placeholder in an approved tile on ${language}`,
    text: ["--color-bg"],
    on: ["--color-mark-on-language", language],
  },
];

/**
 * @param {string} css
 * @returns {Map<string, string>}
 */
export function readTokens(css) {
  const tokens = new Map();
  for (const [, name, value] of css.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    if (name !== undefined && value !== undefined && !tokens.has(name)) {
      tokens.set(name, value.trim());
    }
  }
  return tokens;
}

/**
 * @param {string} value
 * @returns {Color}
 */
export function parseColor(value) {
  const hex = /^#([0-9a-f]{6})$/i.exec(value);
  if (hex?.[1] !== undefined) {
    const number = Number.parseInt(hex[1], 16);
    return { r: number >> 16, g: (number >> 8) & 255, b: number & 255, a: 1 };
  }
  const rgba = /^rgba?\(([^)]+)\)$/.exec(value);
  const parts = rgba?.[1]?.split(",").map((part) => Number(part.trim())) ?? [];
  const [r, g, b, a = 1] = parts;
  if (r === undefined || g === undefined || b === undefined || parts.some(Number.isNaN)) {
    throw new Error(`"${value}" is not a #rrggbb or rgba() colour`);
  }
  return { r, g, b, a };
}

/**
 * @param {Color} top
 * @param {Color} bottom
 * @returns {Color}
 */
function over(top, bottom) {
  /** @param {number} above @param {number} below */
  const mix = (above, below) => above * top.a + below * (1 - top.a);
  return { r: mix(top.r, bottom.r), g: mix(top.g, bottom.g), b: mix(top.b, bottom.b), a: 1 };
}

/** @param {Color} color */
function luminance(color) {
  /** @param {number} channel */
  const linear = (channel) => {
    const share = channel / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(color.r) + 0.7152 * linear(color.g) + 0.0722 * linear(color.b);
}

/**
 * @param {Color} one
 * @param {Color} other
 */
export function contrast(one, other) {
  const [lighter, darker] = [luminance(one), luminance(other)].sort((a, b) => b - a);
  return ((lighter ?? 0) + 0.05) / ((darker ?? 0) + 0.05);
}

/**
 * @param {string} css
 * @returns {Problem[]}
 */
export function findContrastProblems(css) {
  const tokens = readTokens(css);
  /** @param {string} name */
  const color = (name) => {
    const value = tokens.get(name);
    if (value === undefined) throw new Error(`${tokensFile} does not define ${name}`);
    return parseColor(value);
  };
  const page = color("--color-bg");
  const dimmed = Number(tokens.get("--tile-dimmed-opacity"));
  if (!(dimmed > 0 && dimmed <= 1)) {
    throw new Error(`${tokensFile} must define --tile-dimmed-opacity between 0 and 1`);
  }
  /**
   * @param {string[]} layers
   * @param {number} opacity
   */
  const flat = (layers, opacity) => {
    const solid = layers.map(color).reduceRight((below, layer) => over(layer, below), page);
    return over({ ...solid, a: opacity }, page);
  };
  /**
   * @param {Pair} pair
   * @param {number} opacity
   */
  const ratio = (pair, opacity) =>
    contrast(flat([...pair.text, ...pair.on], opacity), flat(pair.on, opacity));

  const languages = [...tokens.keys()].filter((name) => languageToken.test(name));
  const tilePairs = languages.flatMap(languagePairs);
  const measured = [
    ...[...fixedPairs, ...tilePairs].map((pair) => ({ what: pair.what, ratio: ratio(pair, 1) })),
    ...[...dimmablePairs, ...tilePairs].map((pair) => ({
      what: `${pair.what}, dimmed by a status filter`,
      ratio: ratio(pair, dimmed),
    })),
  ];
  return measured.filter((entry) => entry.ratio < MINIMUM_RATIO);
}

function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const problems = findContrastProblems(readFileSync(join(root, tokensFile), "utf8"));
  for (const problem of problems) {
    console.error(
      `FAIL ${problem.what}: contrast ${problem.ratio.toFixed(2)}:1 is below ${MINIMUM_RATIO}:1`,
    );
  }
  if (problems.length > 0) {
    console.error(
      `     fix: change the colour or --tile-dimmed-opacity in ${tokensFile} until the text ` +
        "reads on that tile; do not lower the limit",
    );
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
