import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/**
 * @typedef {{ what: string, fix: string }} Problem
 * @typedef {{ manifests: Record<string, string>, dockerfile: string, documents: Record<string, string> }} Sources
 */

export const LICENCE = "PolyForm-Noncommercial-1.0.0";
export const MANIFESTS = [
  "package.json",
  "apps/web/package.json",
  "packages/core/package.json",
  "packages/cli/package.json",
];
export const DOCUMENTS = ["README.md", "docs/self-hosting.md", "docs/cli.md"];
const PUBLISHED_MANIFEST = "packages/cli/package.json";

/**
 * @param {Sources} sources
 * @returns {Problem[]}
 */
export function findLicenceProblems({ manifests, dockerfile, documents }) {
  /** @type {Problem[]} */
  const problems = [];
  for (const [path, text] of Object.entries(manifests)) {
    const manifest = JSON.parse(text);
    if (manifest.license !== LICENCE) {
      problems.push({
        what: `${path} declares the licence "${manifest.license ?? "none"}"`,
        fix: `set "license": "${LICENCE}" in ${path}`,
      });
    }
    if (path === PUBLISHED_MANIFEST && !(manifest.files ?? []).includes("LICENSE")) {
      problems.push({
        what: `${path} does not ship the LICENSE file`,
        fix: `add "LICENSE" to "files" in ${path}`,
      });
    }
  }
  if (!dockerfile.includes(`org.opencontainers.image.licenses="${LICENCE}"`)) {
    problems.push({
      what: "the Docker image does not carry the licence label",
      fix: `add LABEL org.opencontainers.image.licenses="${LICENCE}" to the last stage of Dockerfile`,
    });
  }
  if (!/^COPY LICENSE /m.test(dockerfile.slice(dockerfile.lastIndexOf("\nFROM ")))) {
    problems.push({
      what: "the Docker image does not contain the LICENSE file",
      fix: "add COPY LICENSE ./ to the last stage of Dockerfile",
    });
  }
  for (const [path, text] of Object.entries(documents)) {
    if (!/noncommercial/i.test(text) || !/\]\((\.\.\/)?LICENSE\)/.test(text)) {
      problems.push({
        what: `${path} does not say that Tessera is for noncommercial use`,
        fix: `say in ${path} that use is noncommercial only, with a link to the LICENSE file`,
      });
    }
  }
  return problems;
}

/**
 * @param {string} root
 * @returns {Sources}
 */
export function readSources(root) {
  /** @param {string[]} paths */
  const read = (paths) =>
    Object.fromEntries(paths.map((path) => [path, readFileSync(join(root, path), "utf8")]));
  return {
    manifests: read(MANIFESTS),
    dockerfile: readFileSync(join(root, "Dockerfile"), "utf8"),
    documents: read(DOCUMENTS),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const problems = findLicenceProblems(readSources(root));
  for (const problem of problems) {
    console.error(`FAIL ${problem.what}`);
    console.error(`     fix: ${problem.fix}`);
  }
  if (problems.length > 0) process.exit(1);
}
