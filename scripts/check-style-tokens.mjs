import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const webSource = fileURLToPath(new URL("../apps/web/src", import.meta.url));

/** @typedef {{ file: string, text: string }} Source */

/**
 * @param {readonly Source[]} sources
 * @returns {{ file: string, token: string }[]}
 */
export function findUndefinedTokens(sources) {
  const defined = new Set(
    sources.flatMap(({ text }) =>
      [...text.matchAll(/["\s{;](--[\w-]+)["']?\s*:/g)].map((match) => String(match[1])),
    ),
  );
  return sources
    .filter(({ file }) => file.endsWith(".css"))
    .flatMap(({ file, text }) =>
      [...new Set([...text.matchAll(/var\((--[\w-]+)\)/g)].map((match) => String(match[1])))]
        .filter((token) => !defined.has(token))
        .map((token) => ({ file, token })),
    );
}

/** @returns {Source[]} */
function readSources() {
  return readdirSync(webSource, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.(css|tsx)$/.test(file))
    .map((file) => ({ file, text: readFileSync(join(webSource, file), "utf8") }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = findUndefinedTokens(readSources());
  for (const { file, token } of problems) {
    console.error(`FAIL ${file} uses ${token}, which nothing defines`);
  }
  if (problems.length > 0) {
    console.error(
      "     fix: use a token from apps/web/src/styles/tokens.css, or define the new one there; a value that is not defined is dropped by the browser without a message",
    );
    process.exit(1);
  }
}
