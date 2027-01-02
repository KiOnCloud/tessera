import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (/** @type {string} */ path) => readFileSync(join(root, path), "utf8");
const copied = [...read("Dockerfile").matchAll(/^COPY (?!--from)(.+) \S+$/gm)].flatMap((match) =>
  String(match[1]).split(" "),
);
const ignored = read(".dockerignore").split("\n");

test("the image gets every document that the web app shows", () => {
  const source = join(root, "apps/web/src");
  const documents = readdirSync(source, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file))
    .flatMap((file) => [
      ...readFileSync(join(source, file), "utf8").matchAll(/"(?:\.\.\/)+(docs\/[^"?]+)\?raw"/g),
    ])
    .map((match) => String(match[1]));
  expect(documents).toContain("docs/cli.md");
  for (const document of documents) {
    expect(
      copied.some((path) => path === document || document.startsWith(`${path}/`)),
      `add a COPY of ${document} to the first stage of Dockerfile`,
    ).toBe(true);
    expect(
      ignored.filter((line) => line === document || line === "docs" || line === "docs/*"),
      `let ${document} through in .dockerignore`,
    ).toEqual([]);
  }
});

test("the image gets the manifest of every workspace package", () => {
  for (const folder of ["apps", "packages"]) {
    for (const name of readdirSync(join(root, folder))) {
      const manifest = `${folder}/${name}/package.json`;
      expect(copied, `add COPY ${manifest} ${folder}/${name}/ to Dockerfile`).toContain(manifest);
    }
  }
});
