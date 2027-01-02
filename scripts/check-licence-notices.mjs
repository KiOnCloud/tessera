import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/**
 * @typedef {{ what: string, fix: string }} Problem
 * @typedef {{ manifests: Record<string, string>, dockerfile: string, documents: Record<string, string>, notices: Record<string, string> }} Sources
 */

export const LICENCE = "PolyForm-Noncommercial-1.0.0";
export const MANIFESTS = [
  "package.json",
  "apps/web/package.json",
  "apps/status/package.json",
  "packages/core/package.json",
  "packages/cli/package.json",
  "packages/react/package.json",
];
const MIT_MANIFEST = "packages/react/package.json";
export const NOTICES = [
  "docs/third-party-notices.md",
  "packages/react/NOTICE",
  "packages/react/LICENSE",
];
export const DOCUMENTS = ["README.md", "docs/self-hosting.md", "docs/cli.md"];
/** @type {Record<string, string[]>} */
const SHIPPED = {
  "packages/cli/package.json": ["LICENSE"],
  [MIT_MANIFEST]: ["LICENSE", "NOTICE"],
};

/**
 * @param {Sources} sources
 * @returns {Problem[]}
 */
export function findLicenceProblems({ manifests, dockerfile, documents, notices }) {
  /** @type {Problem[]} */
  const problems = [];
  for (const [path, text] of Object.entries(manifests)) {
    const manifest = JSON.parse(text);
    const licence = path === MIT_MANIFEST ? "MIT" : LICENCE;
    if (manifest.license !== licence) {
      problems.push({
        what: `${path} declares the licence "${manifest.license ?? "none"}"`,
        fix: `set "license": "${licence}" in ${path}`,
      });
    }
    for (const file of SHIPPED[path] ?? []) {
      if ((manifest.files ?? []).includes(file)) continue;
      problems.push({
        what: `${path} does not ship the ${file} file`,
        fix: `add "${file}" to "files" in ${path}`,
      });
    }
  }
  if (!dockerfile.includes(`org.opencontainers.image.licenses="${LICENCE}"`)) {
    problems.push({
      what: "the Docker image does not carry the licence label",
      fix: `add LABEL org.opencontainers.image.licenses="${LICENCE}" to the last stage of Dockerfile`,
    });
  }
  for (const [path, text] of Object.entries(notices)) {
    if (!text.includes("Permission is hereby granted, free of charge")) {
      problems.push({
        what: `${path} does not carry the MIT licence text`,
        fix: `put the full text of the MIT licence back into ${path}; whoever gets the code must get its notice`,
      });
    }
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
    notices: read(NOTICES),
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
