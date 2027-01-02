import { expect, test } from "vitest";
import {
  addWorkspace,
  createProjectFixture,
  later,
  now,
  programAt,
} from "../../test/project-fixture";
import { openSeat } from "./api-auth";
import { apiKey, apiKeyUsage } from "./db/schema";
import {
  createApiKey,
  KEY_MARK,
  listApiKeys,
  MAX_KEYS_PER_PROJECT,
  revokeApiKey,
} from "./repo/api-keys";
import { createProject } from "./repo/projects";

const dev = { id: "dev", name: "Dao" };
const bearer = (secret: string) => new Headers({ authorization: `Bearer ${secret}` });

async function projectWithKey() {
  const fixture = await createProjectFixture();
  const created = await createApiKey(
    fixture.db,
    fixture.project,
    { name: "CI", scopes: ["read", "write"] },
    dev,
    now,
  );
  return { ...fixture, ...created };
}

test("a new key is shown once, stored only as a hash, and listed by its first characters", async () => {
  const { db, project, key, secret } = await projectWithKey();

  expect(secret.startsWith(KEY_MARK)).toBe(true);
  expect(secret).toHaveLength(KEY_MARK.length + 43);
  expect(key).toEqual({
    id: key.id,
    name: "CI",
    prefix: secret.slice(0, 12),
    scopes: ["read", "write"],
    createdBy: "Dao",
    createdAt: now.getTime(),
    lastUsedAt: null,
  });
  expect(await listApiKeys(db, project)).toEqual([{ ...key, createdBy: null }]);
  const [stored] = await db.select().from(apiKey);
  expect(JSON.stringify(stored)).not.toContain(secret.slice(12));
  expect(stored?.hash).toHaveLength(43);
});

test("a valid key opens its own project, by slug or by id, as nobody in particular", async () => {
  const { db, project, secret } = await projectWithKey();

  const access = await openSeat(db, bearer(secret), project.slug, "project.status", later);
  expect(access).toEqual({
    project,
    scopes: ["read", "write"],
    by: programAt(later),
    author: { kind: "key", name: "CI" },
  });
  expect((await openSeat(db, bearer(secret), project.id, "project.status", later)).project.id).toBe(
    project.id,
  );
  expect((await listApiKeys(db, project))[0]?.lastUsedAt).toBe(later.getTime());
});

test("a request without a key, with another scheme or with an unknown key is refused with 401", async () => {
  const { db, project, secret } = await projectWithKey();
  const refused = (headers: Headers) =>
    expect(openSeat(db, headers, project.slug, "project.status", now)).rejects.toMatchObject({
      status: 401,
    });

  await refused(new Headers());
  await refused(new Headers({ authorization: `Basic ${secret}` }));
  await refused(bearer(`${secret}x`));
  await refused(bearer(`${secret.slice(0, 12)}${"A".repeat(35)}`));
  await refused(bearer(secret.slice(KEY_MARK.length)));
});

test("a revoked key is refused at once and leaves the list", async () => {
  const { db, project, key, secret } = await projectWithKey();
  await openSeat(db, bearer(secret), project.slug, "project.status", now);

  await revokeApiKey(db, project, key.id, later);

  await expect(
    openSeat(db, bearer(secret), project.slug, "project.status", later),
  ).rejects.toMatchObject({
    status: 401,
    message: "This API key is not valid. It may have been revoked.",
  });
  expect(await listApiKeys(db, project)).toEqual([]);
  await expect(revokeApiKey(db, project, key.id, later)).rejects.toMatchObject({ status: 404 });
});

test("the key of one project opens no other project, and the answer is the same for a project that does not exist", async () => {
  const { db, workspaceId, project, secret } = await projectWithKey();
  const other = await createProject(
    db,
    { workspaceId, name: "Other", sourceLang: "en", fileFormat: "json-flat", languages: ["vi"] },
    now,
  );
  const elsewhere = await createProject(
    db,
    {
      workspaceId: await addWorkspace(db, "Globex"),
      name: "Demo",
      sourceLang: "en",
      fileFormat: "json-flat",
      languages: ["vi"],
    },
    now,
  );
  const answers = await Promise.all(
    [other.slug, other.id, elsewhere.id, "no-such-project"].map((ref) =>
      openSeat(db, bearer(secret), ref, "project.status", now).catch((error: unknown) => error),
    ),
  );

  for (const answer of answers) {
    expect(answer).toMatchObject({
      status: 403,
      message: "This API key belongs to another project.",
    });
  }
  expect(elsewhere.slug).toBe(project.slug);
  await expect(
    revokeApiKey(db, other, (await listApiKeys(db, project))[0]?.id ?? "", now),
  ).rejects.toMatchObject({ status: 404 });
});

test("past the limit of a minute the key gets 429 with the seconds to wait, and works again in the next minute", async () => {
  const { db, project, key, secret } = await projectWithKey();
  const minute = new Date("2026-03-01T09:00:20.000Z");
  const call = (at: Date) => openSeat(db, bearer(secret), project.slug, "project.status", at, 3);

  await call(minute);
  await call(minute);
  await call(minute);
  await expect(call(minute)).rejects.toMatchObject({
    status: 429,
    retryAfterSeconds: 40,
    message: "Too many requests with this API key. Try again in 40 seconds.",
  });
  await expect(call(new Date("2026-03-01T09:00:59.500Z"))).rejects.toMatchObject({
    retryAfterSeconds: 1,
  });

  await call(new Date("2026-03-01T09:01:00.000Z"));
  expect(await db.select().from(apiKeyUsage)).toEqual([
    { keyId: key.id, windowStart: Date.parse("2026-03-01T09:01:00.000Z"), count: 1 },
  ]);
});

test("requests at the same moment cannot pass the limit together, and each key has its own count", async () => {
  const { db, project, secret } = await projectWithKey();
  const second = await createApiKey(
    db,
    project,
    { name: "Deploy", scopes: ["read", "write"] },
    dev,
    now,
  );
  const call = (key: string) => openSeat(db, bearer(key), project.slug, "project.status", now, 2);

  const results = await Promise.allSettled([call(secret), call(secret), call(secret)]);

  expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(2);
  expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
  await expect(call(second.secret)).resolves.toMatchObject({
    author: { kind: "key", name: "Deploy" },
  });
});

test("a project holds a limited number of keys with distinct names", async () => {
  const { db, project } = await projectWithKey();

  await expect(
    createApiKey(db, project, { name: "CI", scopes: ["read", "write"] }, dev, now),
  ).rejects.toMatchObject({ status: 409 });
  for (let index = 1; index < MAX_KEYS_PER_PROJECT; index += 1) {
    await createApiKey(db, project, { name: `Key ${index}`, scopes: ["read", "write"] }, dev, now);
  }
  await expect(
    createApiKey(db, project, { name: "One too many", scopes: ["read", "write"] }, dev, now),
  ).rejects.toMatchObject({
    status: 409,
    message: "A project can have at most 20 API keys. Revoke one you no longer use.",
  });
});

test("a key holds the scopes chosen for it, and at least one", async () => {
  const { db, project, actorId } = await createProjectFixture();
  const by = { id: actorId, name: "Linh" };
  const { secret } = await createApiKey(
    db,
    project,
    { name: "Vendor", scopes: ["translate", "read"] },
    by,
    now,
  );

  expect((await openSeat(db, bearer(secret), project.slug, "project.status", now)).scopes).toEqual([
    "read",
    "translate",
  ]);
  expect((await listApiKeys(db, project))[0]?.createdBy).toBe("Linh");
  await expect(
    createApiKey(db, project, { name: "Empty", scopes: [] }, by, now),
  ).rejects.toMatchObject({ status: 400 });
});
