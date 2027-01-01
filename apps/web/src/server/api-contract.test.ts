import { API_BASE, API_ENDPOINTS, type ApiEndpoint } from "@tessera/core/api-contract";
import { expect, test } from "vitest";
import { type KeyScope, type ProjectAction, RULES } from "./authz";

const files = import.meta.glob<string>("../routes/api/v1/*.ts", {
  query: "?raw",
  import: "default",
  eager: true,
});

const nameless = (path: string) => path.replace(/\$\w+|\{\w+\}/g, "{}");

const keysOf = (action: string): readonly KeyScope[] => {
  const rule = RULES[action as ProjectAction];
  return "keys" in rule ? rule.keys : [];
};

const served = Object.values(files).flatMap((source) => {
  const path = /createFileRoute\(\s*"([^"]+)"/.exec(source)?.[1] ?? "";
  return [...source.matchAll(/([A-Z]+): guardedKeyRoute\(\s*"([^"]+)"/g)].map(
    ([, method, action = ""]) => ({
      request: `${method} ${nameless(path)}`,
      scopes: [...keysOf(action)].sort(),
    }),
  );
});

const described = API_ENDPOINTS.map(({ method, path, scopes }: ApiEndpoint) => ({
  request: `${method} ${nameless(`${API_BASE}${path}`)}`,
  scopes: [...scopes].sort(),
}));

const byRequest = (a: { request: string }, b: { request: string }) =>
  a.request.localeCompare(b.request);

test("packages/core/src/api-contract.ts describes every route an API key can call, with its scopes", () => {
  expect(described.toSorted(byRequest)).toEqual(served.toSorted(byRequest));
});

test("the route files were found", () => {
  expect(served.length).toBeGreaterThan(20);
});
