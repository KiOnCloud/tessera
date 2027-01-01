import { expect, test } from "vitest";
import { isNamespace, nameInProject } from "./namespaces";

test("a namespace is a plain file name, never a path", () => {
  for (const name of ["default", "checkout", "ios-App_2.0", "7"]) {
    expect(isNamespace(name)).toBe(true);
  }
  for (const name of ["", "..", ".hidden", "a/b", "a b", "ví", "x".repeat(81)]) {
    expect(isNamespace(name)).toBe(false);
  }
});

test("only a key outside the default namespace names it", () => {
  expect(nameInProject({ namespace: "default", name: "a" })).toBe("a");
  expect(nameInProject({ namespace: "web", name: "a" })).toBe("web: a");
});
