import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import {
  findDisallowedPackages,
  isLicenseAllowed,
  parseAllowedLicenses,
} from "./check-licenses.mjs";

const allowed = parseAllowedLicenses("# comment\nMIT\n\nApache-2.0\r\nISC\n");

describe("parseAllowedLicenses", () => {
  test("ignores blank lines and lines starting with #", () => {
    expect([...allowed]).toEqual(["MIT", "Apache-2.0", "ISC"]);
  });

  test("the repository list does not allow strong copyleft", () => {
    const listPath = join(dirname(fileURLToPath(import.meta.url)), "allowed-licenses.txt");
    const repositoryList = parseAllowedLicenses(readFileSync(listPath, "utf8"));
    for (const license of ["GPL-2.0-only", "GPL-3.0-only", "GPL-3.0-or-later", "AGPL-3.0-only"]) {
      expect(isLicenseAllowed(license, repositoryList)).toBe(false);
    }
  });
});

describe("isLicenseAllowed", () => {
  test.each([
    ["MIT", true],
    ["GPL-3.0-only", false],
    ["MIT OR GPL-3.0-only", true],
    ["(MIT OR Apache-2.0)", true],
    ["MIT AND GPL-3.0-only", false],
    ["MIT AND (ISC OR GPL-3.0-only)", true],
    ["GPL-3.0-only OR (MIT AND LGPL-3.0-only)", false],
    ["Unknown", false],
    ["SEE LICENSE IN LICENSE.md", false],
    ["", false],
    ["(MIT", false],
  ])("%s -> %s", (expression, expected) => {
    expect(isLicenseAllowed(expression, allowed)).toBe(expected);
  });
});

describe("findDisallowedPackages", () => {
  test("names the package, its version and its licence", () => {
    const report = {
      MIT: [{ name: "left-pad", versions: ["1.3.0"] }],
      "GPL-3.0-only": [{ name: "copyleft-lib", versions: ["2.0.0", "2.1.0"] }],
      Unknown: [{ name: "mystery" }],
    };
    expect(findDisallowedPackages(report, allowed)).toEqual([
      { name: "copyleft-lib", versions: ["2.0.0", "2.1.0"], license: "GPL-3.0-only" },
      { name: "mystery", versions: [], license: "Unknown" },
    ]);
  });

  test("accepts a report where every licence is allowed", () => {
    const report = {
      MIT: [{ name: "a", versions: ["1.0.0"] }],
      "MIT OR Apache-2.0": [{ name: "b" }],
    };
    expect(findDisallowedPackages(report, allowed)).toEqual([]);
  });
});
