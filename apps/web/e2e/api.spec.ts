import { expect, type Page, test } from "@playwright/test";
import type {
  ApiBulk,
  ApiInbox,
  ApiKeyEntry,
  ApiKeys,
  ApiLogin,
  ApiLoginState,
  ApiPublication,
  ApiPublications,
  ApiVersions,
} from "@tessera/core/api";
import { API_ENDPOINTS, type ApiEndpoint, pathOf } from "@tessera/core/api-contract";
import { problemsWith } from "@tessera/core/json-schema";
import type { OpenApiDocument } from "@tessera/core/openapi";
import { addPublication, approveLogin, createProject, open, signedIn } from "./helpers";

type Asked = {
  method?: string;
  path: string;
  body?: unknown;
  picture?: Buffer;
  key?: string;
  personal?: true;
};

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

async function logIn(page: Page, server: string): Promise<string> {
  const post = async <Answer>(path: string, body: object): Promise<Answer> => {
    const response = await fetch(`${server}/api/v1/login/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return response.json();
  };
  const login = await post<ApiLogin>("start", { name: "Inbox reader" });
  await approveLogin(page, login.page, login.code);
  const state = await post<ApiLoginState>("collect", { device: login.device });
  if (state.status !== "approved") throw new Error(`the login is ${state.status}`);
  return state.token;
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
  const person = await logIn(page, server);
  const picture = await page.screenshot();
  const address = await addPublication(page, "catalog", "Web");
  await context.close();

  const described = await fetch(`${server}/api/v1/openapi.json`);
  expect(described.status).toBe(200);
  const document: OpenApiDocument = await described.json();
  const called = new Set<string>();

  const call = async ({ method = "GET", path, body, picture, key = full, personal }: Asked) => {
    const root = personal === true ? "/api/v1" : "/api/v1/projects/catalog";
    const fits = (one: ApiEndpoint) => one.method === method && one.outsideProject === personal;
    const response = await fetch(`${server}${root}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": picture === undefined ? "application/json" : "image/png",
      },
      body:
        picture === undefined
          ? body === undefined
            ? undefined
            : JSON.stringify(body)
          : new Uint8Array(picture),
    });
    const [pathOnly = ""] = path.split("?");
    const endpoint = API_ENDPOINTS.find((one) => fits(one) && shapeOf(one.path).test(pathOnly));
    if (endpoint === undefined) throw new Error(`${method} ${path} is not in the contract`);
    const answers = document.paths[pathOf(endpoint)]?.[method.toLowerCase()]?.responses as Record<
      string,
      { content?: Record<string, { schema: object }> }
    >;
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

  const screens = `/keys/${greeting.id}/screenshots`;
  const sent = { method: "POST", path: `${screens}?filename=home.png`, picture };
  const added = await done<{ id: string }>(sent);
  expect(added).toMatchObject({ name: "home.png", contentType: "image/png", width: 1280 });
  expect(await done({ path: screens })).toEqual({ screenshots: [added] });
  await done({ path: `/screenshots/${added.id}` });
  expect((await call({ ...sent, key: translator })).status).toBe(403);
  const text = { method: "POST", path: screens, body: { not: "a picture" } };
  expect((await call(text)).status).toBe(400);
  const gone = { method: "DELETE", path: `/screenshots/${added.id}` };
  expect((await call(gone)).status).toBe(204);
  expect((await call(gone)).status).toBe(404);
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

  expect(
    await done<{ left: number }>({
      method: "POST",
      path: "/checks/proofread",
      body: { languages: ["vi"], dryRun: true },
    }),
  ).toMatchObject({ read: 0, left: expect.any(Number) });

  const { publications } = await done<ApiPublications>({ path: "/publications" });
  const [web] = publications;
  expect(web).toMatchObject({ name: "Web", url: address, liveVersion: 1 });
  const publishing = `/publications/${web?.id}`;
  const publishNow = { method: "POST", path: `${publishing}/publish` };
  expect((await call({ ...publishNow, key: translator })).status).toBe(403);
  const { latestVersion, files } = await done<ApiPublication>(publishNow);
  expect(latestVersion).toBeGreaterThan(1);
  const english = files.find(({ lang }) => lang === "en");
  expect(await (await fetch(english?.url ?? "")).json()).toMatchObject({
    "home.greeting": expect.any(String),
  });
  const { versions } = await done<ApiVersions>({ path: `${publishing}/versions` });
  expect(versions[0]).toMatchObject({ number: latestVersion, live: true });
  const back = { method: "POST", path: `${publishing}/versions/1/live` };
  expect(await done(back)).toMatchObject({ liveVersion: 1, latestVersion });
  expect((await call({ method: "POST", path: `${publishing}/versions/99/live` })).status).toBe(404);

  const said = await done<{ thread: { id: string } }>({
    method: "POST",
    path: "/comments",
    body: { key: "home.greeting", lang: "vi", text: "Is this formal enough?" },
  });
  await done({ path: "/comments" });
  const asPerson = { key: person, personal: true } as const;
  expect(await done({ path: "/projects", ...asPerson })).toMatchObject({
    projects: expect.arrayContaining([expect.objectContaining({ slug: "catalog" })]),
  });
  const inbox = await done<ApiInbox>({ path: "/inbox", ...asPerson });
  const [told] = inbox.notifications;
  expect(told).toMatchObject({ project: "catalog", key: "home.greeting", read: false });
  await done({
    method: "POST",
    path: "/inbox/read",
    body: { comments: [told?.comment] },
    ...asPerson,
  });
  expect(await done({ path: "/inbox", ...asPerson })).toMatchObject({
    notifications: [{ key: "home.greeting", read: true }],
  });
  expect((await call({ path: "/inbox", personal: true })).status).toBe(403);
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
