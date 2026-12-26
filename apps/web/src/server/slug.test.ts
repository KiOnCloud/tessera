import { expect, test } from "vitest";
import { slugify, uniqueSlug } from "./slug";

test("a name becomes lower-case words joined by dashes", () => {
  expect(slugify("Kopi mobile")).toBe("kopi-mobile");
  expect(slugify("  Web App (v2)!  ")).toBe("web-app-v2");
});

test("accents are removed instead of dropping the letter", () => {
  expect(slugify("Cà phê Đà Lạt")).toBe("ca-phe-da-lat");
  expect(slugify("Über Café")).toBe("uber-cafe");
});

test("a name with no latin letters or digits falls back to a fixed word", () => {
  expect(slugify("日本語")).toBe("project");
  expect(slugify("---")).toBe("project");
});

test("a long name is cut without leaving a dash at the end", () => {
  const slug = slugify(`${"a".repeat(39)} tail`);
  expect(slug).toBe("a".repeat(39));
});

test("a taken slug gets the next free number", () => {
  expect(uniqueSlug("demo", [])).toBe("demo");
  expect(uniqueSlug("demo", ["demo"])).toBe("demo-2");
  expect(uniqueSlug("demo", ["demo", "demo-2", "demo-3"])).toBe("demo-4");
});
