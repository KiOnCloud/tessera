import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/**
 * @typedef {{ name: string, versions: string[], license: string }} LicensedPackage
 * @typedef {Record<string, Array<{ name: string, versions?: string[] }>>} PnpmLicenseReport
 * @typedef {{ pattern: string, license: string }} LicenseException
 */

/**
 * @param {string} text
 * @returns {Set<string>}
 */
export function parseAllowedLicenses(text) {
  return new Set(
    text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line !== "" && !line.startsWith("#")),
  );
}

/**
 * @param {string} text
 * @returns {LicenseException[]}
 */
export function parseLicenseExceptions(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"))
    .map((line) => {
      const separator = line.indexOf("=");
      if (separator === -1) {
        throw new Error(`licence exception "${line}" must be written as "pattern = licence"`);
      }
      return {
        pattern: line.slice(0, separator).trim(),
        license: line.slice(separator + 1).trim(),
      };
    });
}

/**
 * @param {string} name
 * @param {string} pattern
 * @returns {boolean}
 */
function matchesPackagePattern(name, pattern) {
  if (!pattern.endsWith("*")) return name === pattern;
  const prefix = pattern.slice(0, -1);
  return name.startsWith(prefix) && !name.slice(prefix.length).includes("/");
}

/**
 * @param {string} name
 * @param {string} license
 * @param {LicenseException[]} exceptions
 * @returns {boolean}
 */
export function isExcepted(name, license, exceptions) {
  return exceptions.some(
    (exception) => exception.license === license && matchesPackagePattern(name, exception.pattern),
  );
}

/**
 * @param {string} expression
 * @param {Set<string>} allowed
 * @returns {boolean}
 */
export function isLicenseAllowed(expression, allowed) {
  const tokens = expression.match(/\(|\)|[^\s()]+/g) ?? [];
  let position = 0;

  /** @returns {boolean} */
  const parseAlternatives = () => {
    let result = parseConjunction();
    while (tokens[position] === "OR") {
      position++;
      const next = parseConjunction();
      result = result || next;
    }
    return result;
  };

  /** @returns {boolean} */
  const parseConjunction = () => {
    let result = parseTerm();
    while (tokens[position] === "AND") {
      position++;
      const next = parseTerm();
      result = result && next;
    }
    return result;
  };

  /** @returns {boolean} */
  const parseTerm = () => {
    const token = tokens[position++];
    if (token === undefined) return false;
    if (token === "(") {
      const inner = parseAlternatives();
      if (tokens[position++] !== ")") return false;
      return inner;
    }
    return allowed.has(token);
  };

  const result = parseAlternatives();
  return result && position === tokens.length;
}

/**
 * @param {PnpmLicenseReport} report
 * @param {Set<string>} allowed
 * @param {LicenseException[]} [exceptions]
 * @returns {LicensedPackage[]}
 */
export function findDisallowedPackages(report, allowed, exceptions = []) {
  return Object.entries(report)
    .filter(([license]) => !isLicenseAllowed(license, allowed))
    .flatMap(([license, packages]) =>
      packages
        .filter((entry) => !isExcepted(entry.name, license, exceptions))
        .map((entry) => ({ name: entry.name, versions: entry.versions ?? [], license })),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
}

function main() {
  const scriptsDir = dirname(fileURLToPath(import.meta.url));
  const allowed = parseAllowedLicenses(
    readFileSync(join(scriptsDir, "allowed-licenses.txt"), "utf8"),
  );
  const output = execSync("pnpm licenses list --json", {
    cwd: join(scriptsDir, ".."),
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  const exceptions = parseLicenseExceptions(
    readFileSync(join(scriptsDir, "license-exceptions.txt"), "utf8"),
  );
  const disallowed = findDisallowedPackages(JSON.parse(output), allowed, exceptions);
  for (const entry of disallowed) {
    console.error(`FAIL ${entry.name}@${entry.versions.join(", ")} is licensed ${entry.license}`);
  }
  if (disallowed.length > 0) {
    console.error(
      "     fix: remove the dependency or replace it with one under a licence listed in " +
        "scripts/allowed-licenses.txt; adding a licence there, or a package to " +
        "scripts/license-exceptions.txt, needs the repository owner",
    );
    process.exit(1);
  }
  console.info("dependency licences: pass");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
