import { expect, test } from "vitest";
import { findLicenceProblems, LICENCE, readSources } from "./check-licence-notices.mjs";

const sources = readSources(new URL("..", import.meta.url).pathname.replace(/^\/(\w:)/, "$1"));

/**
 * @param {string} path
 * @param {(manifest: Record<string, unknown>) => void} change
 */
const withManifest = (path, change) => {
  const manifest = JSON.parse(sources.manifests[path] ?? "{}");
  change(manifest);
  return { ...sources, manifests: { ...sources.manifests, [path]: JSON.stringify(manifest) } };
};

const whatOf = (/** @type {ReturnType<typeof findLicenceProblems>} */ problems) =>
  problems.map((problem) => problem.what);

test("the repository names its licence everywhere a person gets the product", () => {
  expect(findLicenceProblems(sources)).toEqual([]);
});

test("a package with another licence, or none, is reported", () => {
  const other = withManifest("apps/web/package.json", (manifest) => {
    manifest.license = "MIT";
  });
  const none = withManifest("packages/core/package.json", (manifest) => {
    delete manifest.license;
  });

  expect(whatOf(findLicenceProblems(other))).toEqual([
    'apps/web/package.json declares the licence "MIT"',
  ]);
  expect(whatOf(findLicenceProblems(none))).toEqual([
    'packages/core/package.json declares the licence "none"',
  ]);
});

test("the published CLI package must ship the LICENSE file", () => {
  const withoutFile = withManifest("packages/cli/package.json", (manifest) => {
    manifest.files = ["dist"];
  });

  const [problem] = findLicenceProblems(withoutFile);
  expect(problem?.what).toBe("packages/cli/package.json does not ship the LICENSE file");
  expect(problem?.fix).toContain('add "LICENSE" to "files"');
});

test("an image without the licence label or the LICENSE file is reported", () => {
  const unlabelled = sources.dockerfile.replace(
    `org.opencontainers.image.licenses="${LICENCE}"`,
    'org.opencontainers.image.licenses="MIT"',
  );
  const fileOnlyInBuildStage = sources.dockerfile.replace(/^COPY LICENSE .*$/m, "");

  expect(whatOf(findLicenceProblems({ ...sources, dockerfile: unlabelled }))).toEqual([
    "the Docker image does not carry the licence label",
  ]);
  expect(whatOf(findLicenceProblems({ ...sources, dockerfile: fileOnlyInBuildStage }))).toEqual([
    "the Docker image does not contain the LICENSE file",
  ]);
});

test("a document that hands out the product without the noncommercial limit is reported", () => {
  const silent = {
    ...sources,
    documents: { ...sources.documents, "docs/self-hosting.md": "# Self-hosting\n\nRun the image." },
  };

  const [problem] = findLicenceProblems(silent);
  expect(problem?.what).toBe(
    "docs/self-hosting.md does not say that Tessera is for noncommercial use",
  );
  expect(problem?.fix).toContain("link to the LICENSE file");
});

test("the package for other people's apps is MIT and carries its notices", () => {
  const closed = withManifest("packages/react/package.json", (manifest) => {
    manifest.license = LICENCE;
    manifest.files = ["dist", "LICENSE"];
  });
  expect(whatOf(findLicenceProblems(closed))).toEqual([
    `packages/react/package.json declares the licence "${LICENCE}"`,
    "packages/react/package.json does not ship the NOTICE file",
  ]);

  const cut = {
    ...sources,
    notices: { ...sources.notices, "docs/third-party-notices.md": "# None" },
  };
  expect(whatOf(findLicenceProblems(cut))).toEqual([
    "docs/third-party-notices.md does not carry the MIT licence text",
  ]);
});
