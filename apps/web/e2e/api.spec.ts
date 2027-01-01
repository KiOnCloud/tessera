import { expect, type Page, test } from "@playwright/test";
import type { ApiBulk, ApiKeyEntry, ApiKeys } from "@tessera/core/api";
import { API_BASE, API_ENDPOINTS } from "@tessera/core/api-contract";
import { problemsWith } from "@tessera/core/json-schema";
import type { OpenApiDocument } from "@tessera/core/openapi";
import { createProject, open, signedIn } from "./helpers";

type Asked = { method?: string; path: string; body?: unknown; key?: string };

async function createKey(page: Page, name: string, scopes: RegExp[]) {
  await open(page, "/p/catalog/settings");
  await page.getByLabel("Key name").fill(name);
  for (const scope of [/^Read:/, /^Write:/, /^Translate:/]) {
    const wanted = scopes.some(({ source }) => source === scope.source);
    await page.getByLabel(scope).setChecked(wanted);
  }
  await page.getByRole("button", { name: "Create key" }).click();
  return ((await page.getByTestId("new-api-key").textContent()) ?? "").trim();
}

const shapeOf = (path: string) => new RegExp(`^${path.replace(/\{\w+\}/g, "[^/]+")}$`);

test("a program does through the API what people do on the web, and every answer fits the published description", async ({
  browser,
  baseURL,
}) => {
  const server = baseURL ?? "";
  const { context, page } = await signedIn(browser, "owner@acme.test");
  await createProject(page, "Catalog", "vi, ja");
  const full = await createKey(page, "Sync", [/^Read:/, /^Write:/]);
  const translator = await createKey(page, "Vendor", [/^Read:/, /^Translate:/]);
  await context.close();

  const described = await fetch(`${server}/api/v1/openapi.json`);
  expect(described.status).toBe(200);
  const document: OpenApiDocument = await described.json();
  const called = new Set<string>();

  const call = async ({ method = "GET", path, body, key = full }: Asked) => {
    const response = await fetch(`${server}/api/v1/projects/catalog${path}`, {
      method,
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const [pathOnly = ""] = path.split("?");
    const endpoint = API_ENDPOINTS.find(
      (one) => one.method === method && shapeOf(one.path).test(pathOnly),
    );
    if (endpoint === undefined) throw new Error(`${method} ${path} is not in the contract`);
    const answers = document.paths[`${API_BASE}${endpoint.path}`]?.[method.toLowerCase()]
      ?.responses as Record<string, { content?: Record<string, { schema: object }> }>;
    const answer = answers[String(response.status)];
    expect(answer, `${method} ${path} answered ${response.status}`).toBeDefined();
    const schema = answer?.content?.["application/json"]?.schema;
    const text = await response.text();
    const value = schema === undefined ? text : JSON.parse(text);
    if (schema !== undefined) {
      expect(problemsWith(value, schema, document.components.schemas), path).toEqual([]);
    }
    if (response.ok) called.add(endpoint.id);
    return { status: response.status, value };
  };
  const done = async <Answer>(asked: Asked): Promise<Answer> => {
    const { status, value } = await call(asked);
    expect(status, `${asked.method ?? "GET"} ${asked.path}: ${JSON.stringify(value)}`).toBeLessThan(
      300,
    );
    return value;
  };

  await done({
    method: "POST",
    path: "/import",
    body: { kind: "source", filename: "en.json", text: '{ "cart.empty": "Your cart is empty" }' },
  });
  const greeting = await done<ApiKeyEntry>({
    method: "POST",
    path: "/keys",
    body: { key: "home.greeting", sourceText: "Hello, {{name}}", tags: ["home"] },
  });
  const vi = `/keys/${greeting.id}/translations/vi`;
  expect(
    (
      await call({
        method: "PUT",
        path: vi,
        body: { text: "Chào bạn", status: "approved" },
      })
    ).status,
  ).toBe(422);
  await done({
    method: "PUT",
    path: vi,
    key: translator,
    body: { text: "Chào {{name}}", status: "review" },
  });
  await done({ path: `${vi}/history` });
  await done({ path: `${vi}/suggestions` });
  await done({
    method: "PATCH",
    path: `/keys/${greeting.id}`,
    body: { context: "Top of the home page", tags: ["home", "ios"] },
  });
  expect(await done<ApiKeyEntry>({ path: `/keys/${greeting.id}` })).toMatchObject({
    context: "Top of the home page",
    tags: ["home", "ios"],
    translations: { vi: { text: "Chào {{name}}", status: "review" } },
  });
  const found = await done<ApiKeys>({ path: "/keys?tags=ios&languages=vi&status=review" });
  expect(found.keys.map(({ key }) => key)).toEqual(["home.greeting"]);

  const approved = await done<ApiBulk>({
    method: "POST",
    path: "/bulk",
    key: translator,
    body: { action: "approve", filter: { tags: "ios" }, languages: ["vi"] },
  });
  expect(approved).toMatchObject({ changed: 1, nextCursor: null });
  const moving = { action: "delete", keyIds: [greeting.id] };
  expect(
    (await call({ method: "POST", path: "/bulk", key: translator, body: moving })).status,
  ).toBe(403);
  await done({ path: "/operations" });
  await done({ method: "POST", path: `/operations/${approved.operation}/undo` });

  await done({ path: "/status" });
  await done({ path: "/export?lang=vi" });
  await done({ path: "/entries?lang=en" });
  await done({ path: "/tags" });
  await done({ path: "/memory" });
  await done({
    method: "POST",
    path: "/memory",
    body: {
      filename: "old.tmx",
      text: '<tmx version="1.4"><header srclang="en"/><body><tu><tuv xml:lang="en"><seg>Save</seg></tuv><tuv xml:lang="vi"><seg>Lưu</seg></tuv></tu></body></tmx>',
    },
  });

  const term = await done<{ id: string }>({
    method: "POST",
    path: "/glossary",
    body: { term: "Tessera", kind: "keep" },
  });
  await done({
    method: "PUT",
    path: `/glossary/${term.id}`,
    body: { term: "Tessera", kind: "keep", caseSensitive: true },
  });
  await done({ path: "/glossary" });
  expect((await call({ method: "DELETE", path: `/glossary/${term.id}` })).status).toBe(204);

  await done({ method: "PUT", path: vi, body: { text: "Chào {{name}} ", status: "review" } });
  const { findings } = await done<{ findings: Record<string, unknown>[] }>({
    path: "/checks?lang=vi",
  });
  const space = findings.find(({ check }) => check === "edge-spaces");
  await done({
    method: "POST",
    path: "/checks/ignored",
    body: {
      keyId: space?.keyId,
      lang: space?.lang,
      check: space?.check,
      detail: space?.detail,
      ignored: true,
    },
  });

  const said = await done<{ thread: { id: string } }>({
    method: "POST",
    path: "/comments",
    body: { key: "home.greeting", lang: "vi", text: "Is this formal enough?" },
  });
  await done({ path: "/comments" });
  await done({ method: "PATCH", path: `/comments/${said.thread.id}`, body: { open: false } });

  expect((await call({ method: "DELETE", path: `/keys/${greeting.id}` })).status).toBe(204);
  await done({ path: "/trash" });
  await done({ method: "POST", path: "/trash/restore", body: { keyIds: [greeting.id] } });
  expect((await call({ method: "DELETE", path: `/keys/${greeting.id}` })).status).toBe(204);
  expect(
    await done({ method: "POST", path: "/trash/purge", body: { keyIds: [greeting.id] } }),
  ).toEqual({ purged: 1 });

  expect(API_ENDPOINTS.map(({ id }) => id).filter((id) => !called.has(id))).toEqual([]);
});
