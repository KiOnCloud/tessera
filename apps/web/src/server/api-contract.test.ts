import { API_ENDPOINTS, pathOf } from "@tessera/core/api-contract";
import { expect, test } from "vitest";
import { type KeyAction, scopesFor } from "./authz";

const files = import.meta.glob<string>("../routes/api/v1/*.ts", {
  query: "?raw",
  import: "default",
  eager: true,
});

const nameless = (path: string) => path.replace(/\$\w+|\{\w+\}/g, "{}");

const served = Object.values(files).flatMap((source) => {
  const path = /createFileRoute\(\s*"([^"]+)"/.exec(source)?.[1] ?? "";
  return [...source.matchAll(/([A-Z]+): guarded(?:Key|Caller)Route\(\s*"([^"]+)"/g)].map(
    ([, method, action = ""]) => ({
      request: `${method} ${nameless(path)}`,
      scopes: [...scopesFor(action as KeyAction)].sort(),
    }),
  );
});

const described = API_ENDPOINTS.map((endpoint) => ({
  request: `${endpoint.method} ${nameless(pathOf(endpoint))}`,
  scopes: [...endpoint.scopes].sort(),
}));

const byRequest = (a: { request: string }, b: { request: string }) =>
  a.request.localeCompare(b.request);

test("packages/core/src/api-contract.ts describes every route an API key can call, with its scopes", () => {
  expect(described.toSorted(byRequest)).toEqual(served.toSorted(byRequest));
});

test("the route files were found", () => {
  expect(served.length).toBeGreaterThan(20);
});
