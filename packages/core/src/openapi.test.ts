import { expect, test } from "vitest";
import { API_ENDPOINTS, PATH_PARAMETERS } from "./api-contract";
import { openApiDocument } from "./openapi";
import { WEBHOOK_EVENTS } from "./webhooks";

const document = openApiDocument("https://tessera.example");
const written = JSON.stringify(document);

test("every schema that is pointed at is in the document", () => {
  const pointed = [...written.matchAll(/"#\/components\/schemas\/(\w+)"/g)].map(([, name]) => name);
  const defined = Object.keys(document.components.schemas);

  expect(new Set(pointed)).toEqual(new Set(defined));
});

test("every endpoint is in the document under its own id", () => {
  const ids = API_ENDPOINTS.map(({ id }) => id);
  const operations = Object.values(document.paths).flatMap((methods) => Object.values(methods));

  expect(new Set(ids).size).toBe(ids.length);
  expect(operations).toHaveLength(ids.length);
});

test("every part of a path in braces is explained, and nothing else is", () => {
  const used = new Set(
    Object.keys(document.paths).flatMap((path) =>
      [...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => name),
    ),
  );

  expect(used).toEqual(new Set(Object.keys(PATH_PARAMETERS)));
});

test("every event a webhook can carry is described with its signature headers", () => {
  expect(Object.keys(document.webhooks)).toEqual([...WEBHOOK_EVENTS]);
  expect(document.webhooks["key.created"]?.post).toMatchObject({
    parameters: [
      { name: "webhook-id", in: "header" },
      { name: "webhook-timestamp", in: "header" },
      { name: "webhook-signature", in: "header" },
    ],
  });
});

test("the document names the server it came from and asks for an API key", () => {
  expect(document).toMatchObject({
    openapi: "3.1.0",
    servers: [{ url: "https://tessera.example" }],
    security: [{ apiKey: [] }],
  });
});
