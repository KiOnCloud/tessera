import { createTestStorage } from "tessera:test-db";
import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import {
  addUser,
  addWorkspace,
  createProjectFixture,
  nothingLeaves,
  now,
  withoutAi,
} from "../../../test/project-fixture";
import {
  apiKey,
  invitation,
  job,
  member,
  memoryEntry,
  operation,
  project,
  stringKey,
  translationEvent,
  user,
  verification,
  workspace,
} from "../db/schema";
import { runDueJobs } from "../jobs/run";
import { work } from "../jobs/work";
import type { Db } from "../platform";
import { createApiKey } from "./api-keys";
import {
  deleteAccount,
  deleteProject,
  deleteWorkspace,
  projectFolder,
  purgeKeys,
  readAccountEnd,
} from "./deletion";
import { createProject, findProjectById, listProjects } from "./projects";
import { createKey, deleteKey, listStrings, saveTranslation } from "./strings";

const day = 24 * 60 * 60_000;

async function join(db: Db, userId: string, workspaceId: string, role: string) {
  await db.insert(member).values({
    id: crypto.randomUUID(),
    organizationId: workspaceId,
    userId,
    role,
    createdAt: now,
  });
}

async function setUp() {
  const fixture = await createProjectFixture();
  const storage = await createTestStorage();
  const run = (at = now) =>
    runDueJobs(
      {
        db: fixture.db,
        storage,
        mailer: null,
        secret: undefined,
        sendOutbound: nothingLeaves,
        ai: withoutAi,
        clock: () => new Date(at),
      },
      work,
    );
  return { ...fixture, storage, run };
}

test("a deleted project is out of reach at once and then goes with everything in it", async () => {
  const { db, project: target, workspaceId, actorId, storage, run } = await setUp();
  const other = await createProject(
    db,
    { workspaceId, name: "Other", sourceLang: "en", fileFormat: "json-flat", languages: ["vi"] },
    now,
  );
  for (const [owner, name] of [
    [target, "a"],
    [target, "b"],
    [other, "kept"],
  ] as const) {
    const key = await createKey(db, owner, { name, sourceText: name }, actorId, now);
    await saveTranslation(db, owner, { keyId: key.id, lang: "vi", text: name }, actorId, now);
    await storage.put(`${projectFolder(owner.id)}/${name}.png`, {
      bytes: new Uint8Array([1]),
      contentType: "image/png",
    });
  }
  await createApiKey(
    db,
    target,
    { name: "CI", scopes: ["read", "write"] },
    { id: actorId, name: "Linh" },
    now,
  );

  await expect(deleteProject(db, target, "Demi", now)).rejects.toMatchObject({ status: 400 });
  await deleteProject(db, target, " Demo ", now);
  expect((await listProjects(db, workspaceId)).map(({ name }) => name)).toEqual(["Other"]);
  expect(await findProjectById(db, target.id)).toBeNull();
  expect(await db.select().from(apiKey)).toEqual([]);
  const again = await createProject(
    db,
    { workspaceId, name: "Demo", sourceLang: "en", fileFormat: "json-flat", languages: [] },
    now,
  );
  expect(again.slug).toBe(target.slug);

  await run();
  expect(await db.select().from(project).where(eq(project.id, target.id))).toEqual([]);
  expect((await db.select().from(stringKey)).map(({ name }) => name)).toEqual(["kept"]);
  expect(await db.select().from(translationEvent)).toHaveLength(1);
  expect(await db.select().from(memoryEntry)).toEqual([]);
  expect(await storage.get(`${projectFolder(target.id)}/a.png`)).toBeNull();
  expect(await storage.get(`${projectFolder(other.id)}/kept.png`)).not.toBeNull();
  expect(await db.select().from(job)).toEqual([]);
});

test("a large project is deleted in parts", async () => {
  const { db, project: target, run } = await setUp();
  const rows = Array.from({ length: 2300 }, (_, index) => ({
    id: crypto.randomUUID(),
    projectId: target.id,
    name: `k${index}`,
    sourceText: "x",
    sourceHash: "x",
  }));
  for (let start = 0; start < rows.length; start += 10) {
    await db.insert(stringKey).values(rows.slice(start, start + 10));
  }
  await deleteProject(db, target, "Demo", now);
  expect(await run()).toBe(3);
  expect(await db.select().from(stringKey)).toEqual([]);
});

test("a deleted workspace loses its members at once and its projects after", async () => {
  const { db, project: target, workspaceId, actorId, run } = await setUp();
  const elsewhere = await addWorkspace(db, "Elsewhere");
  await join(db, actorId, workspaceId, "owner");
  await join(db, actorId, elsewhere, "owner");
  await expect(deleteWorkspace(db, workspaceId, "Acne", now)).rejects.toMatchObject({
    status: 400,
  });
  await deleteWorkspace(db, workspaceId, "Acme", now);
  expect((await db.select().from(member)).map((row) => row.organizationId)).toEqual([elsewhere]);
  expect(await findProjectById(db, target.id)).toBeNull();
  await run();
  expect((await db.select().from(workspace)).map(({ name }) => name)).toEqual(["Elsewhere"]);
  expect(await db.select().from(project)).toEqual([]);
});

test("a deleted account leaves its translations without a name and its address nowhere", async () => {
  const { db, project: target, workspaceId, actorId, run } = await setUp();
  const owner = await addUser(db, "Olivia");
  const own = await addWorkspace(db, "Linh alone");
  await join(db, owner, workspaceId, "owner");
  await join(db, actorId, workspaceId, "translator");
  await join(db, actorId, own, "owner");
  const key = await createKey(db, target, { name: "a", sourceText: "A" }, actorId, now);
  await saveTranslation(db, target, { keyId: key.id, lang: "vi", text: "Á" }, actorId, now);
  const [account] = await db.select().from(user).where(eq(user.id, actorId));
  const email = account?.email ?? "";
  await db.insert(invitation).values({
    id: "i",
    organizationId: workspaceId,
    email: email.toUpperCase(),
    role: "developer",
    status: "pending",
    expiresAt: now,
    createdAt: now,
    inviterId: owner,
  });
  await db.insert(verification).values({
    id: "v",
    identifier: "hashed",
    value: actorId,
    expiresAt: now,
    createdAt: now,
    updatedAt: now,
  });

  expect(await readAccountEnd(db, actorId)).toEqual({ alone: ["Linh alone"], needOwner: [] });
  await deleteAccount(db, actorId, now);
  await run();
  expect((await db.select().from(user)).map(({ id }) => id)).toEqual([owner]);
  expect(await db.select().from(invitation)).toEqual([]);
  expect(await db.select().from(verification)).toEqual([]);
  expect((await db.select().from(workspace)).map(({ name }) => name)).toEqual(["Acme"]);
  expect((await listStrings(db, target, {})).rows[0]?.tiles.vi).toMatchObject({ text: "Á" });
});

test("the last owner of a shared workspace cannot leave it without an owner", async () => {
  const { db, workspaceId, actorId, run } = await setUp();
  const translator = await addUser(db, "Dao");
  const alone = await addWorkspace(db, "Alone");
  await join(db, actorId, workspaceId, "owner");
  await join(db, actorId, alone, "owner");
  await join(db, translator, workspaceId, "translator");
  expect(await readAccountEnd(db, actorId)).toEqual({ alone: ["Alone"], needOwner: ["Acme"] });
  await expect(deleteAccount(db, actorId, now)).rejects.toMatchObject({
    status: 409,
    message: expect.stringContaining("Acme"),
  });
  await run();
  expect(await db.select().from(user)).toHaveLength(2);
  expect(await db.select().from(workspace)).toHaveLength(2);

  await db.update(member).set({ role: "owner" }).where(eq(member.userId, translator));
  await Promise.allSettled([deleteAccount(db, actorId, now), deleteAccount(db, translator, now)]);
  const left = await db.select().from(member).where(eq(member.organizationId, workspaceId));
  expect(left.every(({ role }) => role === "owner")).toBe(true);
});

test("the trash is emptied after thirty days, or by hand one key at a time", async () => {
  const { db, project: target, run } = await setUp();
  const add = async (name: string, deletedAt: Date | null) => {
    const key = await createKey(db, target, { name, sourceText: name }, null, now);
    if (deletedAt !== null) await deleteKey(db, target, key.id, null, deletedAt);
    return key.id;
  };
  const live = await add("live", null);
  await add("old", now);
  const recent = await add("recent", new Date(now.getTime() + day));
  await add("newest", new Date(now.getTime() + 2 * day));
  await db.insert(job).values({
    id: "trash.purge",
    kind: "trash.purge",
    payload: {},
    runAt: now,
    createdAt: now,
  });
  await run(new Date(now.getTime() + 30 * day + 1));
  const names = async () => (await db.select().from(stringKey)).map(({ name }) => name).sort();
  expect(await names()).toEqual(["live", "newest", "recent"]);
  await purgeKeys(db, target, [live, recent]);
  expect(await names()).toEqual(["live", "newest"]);
});

test("actions that can no longer be undone are forgotten", async () => {
  const { db, project: target, run } = await setUp();
  const at = (id: string, createdAt: Date) => ({
    id,
    projectId: target.id,
    action: "approve",
    createdAt,
  });
  await db.insert(operation).values([at("old", now), at("new", new Date(now.getTime() + 2 * day))]);
  await db.insert(job).values({
    id: "operation.forget",
    kind: "operation.forget",
    payload: {},
    runAt: now,
    createdAt: now,
  });
  await run(new Date(now.getTime() + 2 * day + 1));
  expect((await db.select().from(operation)).map(({ id }) => id)).toEqual(["new"]);
});
