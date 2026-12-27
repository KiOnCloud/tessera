import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/**
 * @typedef {{ name: string, versions: string[], license: string }} LicensedPackage
 * @typedef {Record<string, Array<{ name: string, versions?: string[] }>>} PnpmLicenseReport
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
 * @returns {LicensedPackage[]}
 */
export function findDisallowedPackages(report, allowed) {
  return Object.entries(report)
    .filter(([license]) => !isLicenseAllowed(license, allowed))
    .flatMap(([license, packages]) =>
      packages.map((entry) => ({ name: entry.name, versions: entry.versions ?? [], license })),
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
  const disallowed = findDisallowedPackages(JSON.parse(output), allowed);
  for (const entry of disallowed) {
    console.error(`FAIL ${entry.name}@${entry.versions.join(", ")} is licensed ${entry.license}`);
  }
  if (disallowed.length > 0) {
    console.error(
      "     fix: remove the dependency or replace it with one under a licence listed in " +
        "scripts/allowed-licenses.txt; adding a licence to that list needs the repository owner",
    );
    process.exit(1);
  }
  console.info("dependency licences: pass");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
