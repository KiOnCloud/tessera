import { createTestStorage } from "tessera:test-db";
import { expect, test, vi } from "vitest";
import { createProjectFixture, now } from "../../test/project-fixture";
import { publication } from "./db/schema";
import { preflight, type Serving, serveLive } from "./live";
import { createPublication, listPublications } from "./repo/publications";
import { createKey } from "./repo/strings";

async function published(serving: Partial<Serving> = {}) {
  const { db, project, actorId } = await createProjectFixture(["vi"]);
  const storage = await createTestStorage();
  await createKey(db, project, { name: "pay", sourceText: "Pay" }, actorId, now);
  await createPublication(
    { db, storage },
    project,
    {
      name: "Web",
      format: "json-flat",
      languages: null,
      namespaces: null,
      tags: null,
      onlyApproved: true,
      automatic: true,
    },
    { actorId, now },
  );
  const [shown] = await listPublications(db, project, "https://tessera.test");
  const waiting: Promise<unknown>[] = [];
  const get = (path: string, headers: Record<string, string> = {}, method = "GET") =>
    serveLive(new Request(`${shown?.url}${path}`, { method, headers }), {
      db,
      storage,
      sharedCache: null,
      afterResponse: (task) => waiting.push(task),
      allowsRead: async () => true,
      network: null,
      ...serving,
    });
  return { db, storage, get, settled: () => Promise.all(waiting) };
}

test("any site may read a file, and a browser asks again for no more than what changed", async () => {
  const { get } = await published();

  const first = await get("/en.json");

  expect(first.status).toBe(200);
  expect(await first.json()).toEqual({ pay: "Pay" });
  expect(Object.fromEntries(first.headers)).toMatchObject({
    "access-control-allow-origin": "*",
    "cache-control": "public, max-age=15, must-revalidate",
    "content-type": "application/json; charset=utf-8",
    "content-security-policy": "default-src 'none'; sandbox",
    "x-content-type-options": "nosniff",
  });
  const etag = first.headers.get("etag") ?? "";
  expect(etag).toMatch(/^"[0-9a-f]{64}"$/);
  for (const known of [etag, `W/${etag}`, `"old", ${etag}`]) {
    const again = await get("/en.json", { "if-none-match": known });
    expect([again.status, await again.text()]).toEqual([304, ""]);
  }
  expect((await get("/en.json", { "if-none-match": '"old"' })).status).toBe(200);
  const head = await get("/en.json", {}, "HEAD");
  expect([head.status, head.headers.get("etag"), await head.text()]).toEqual([200, etag, ""]);
  expect(preflight().headers.get("access-control-allow-methods")).toContain("GET");
});

test.each(["/fr.json", "/", "", "/../en.json", "/en.json/more", "/%E0%A4%A"])(
  "%s is no file",
  async (path) => {
    const { get } = await published();

    const answer = await get(path);

    expect(answer.status).toBe(404);
    expect(answer.headers.get("access-control-allow-origin")).toBe("*");
  },
);

test("a network that asks too much is told to wait, and its answer is not kept", async () => {
  const asked: string[] = [];
  const { get } = await published({
    network: "192.0.2.7",
    allowsRead: async (network) => {
      asked.push(network);
      return false;
    },
  });

  const answer = await get("/en.json");

  expect(answer.status).toBe(429);
  expect(answer.headers.get("retry-after")).toBe("60");
  expect(answer.headers.get("cache-control")).toBe("no-store");
  expect(asked).toEqual(["192.0.2.7"]);
});

test("the shared cache answers the second request without the database or the storage", async () => {
  const kept = new Map<string, Response>();
  const { get, settled, db, storage } = await published({
    sharedCache: {
      match: async (url) => kept.get(url)?.clone(),
      put: async (url, response) => void kept.set(url, response),
    },
  });
  expect((await get("/en.json")).status).toBe(200);
  await settled();
  const ages = [...kept.values()].map(({ headers }) => headers.get("cache-control"));
  expect(ages).toEqual(["max-age=10", "max-age=2592000"]);
  await db.delete(publication);
  const read = vi.spyOn(storage, "get");
  expect(await (await get("/en.json")).json()).toEqual({ pay: "Pay" });
  expect(read).not.toHaveBeenCalled();
});
