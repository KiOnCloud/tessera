import { createTestStorage } from "tessera:test-db";
import { PICTURES_PER_KEY } from "@tessera/core/picture";
import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { pictureOf } from "../../../test/picture";
import {
  createProjectFixture,
  later,
  nothingLeaves,
  now,
  withoutAi,
} from "../../../test/project-fixture";
import { job, screenshot, stringKey } from "../db/schema";
import { runDueJobs } from "../jobs/run";
import { work } from "../jobs/work";
import type { FileStorage } from "../platform/storage";
import { deleteProject, projectFolder, purgeKeys } from "./deletion";
import { createProject } from "./projects";
import { addScreenshot, deleteScreenshot, listScreenshots, readScreenshot } from "./screenshots";
import { createKey, deleteKey } from "./strings";
import { restoreKeys } from "./trash";

const program = { actorId: null, now };
const HOUR = 60 * 60_000;

async function screens(storageOf: (real: FileStorage) => FileStorage = (real) => real) {
  const fixture = await createProjectFixture();
  const { db, project, actorId } = fixture;
  const real = await createTestStorage();
  const deps = { db, storage: storageOf(real) };
  const key = await createKey(db, project, { name: "pay", sourceText: "Pay" }, actorId, now);
  const fileOf = (id: string) => real.get(`${projectFolder(project.id)}/screenshots/${id}`);
  const runAt = (at: Date) =>
    runDueJobs(
      {
        ...deps,
        mailer: null,
        secret: undefined,
        sendOutbound: nothingLeaves,
        ai: withoutAi,
        clock: () => at,
      },
      work,
    );
  const sweep = async (at: Date) => {
    await db.insert(job).values({
      id: crypto.randomUUID(),
      kind: "screenshot.sweep",
      payload: {},
      runAt: at,
      createdAt: at,
    });
    await runAt(at);
  };
  return { ...fixture, deps, keyId: key.id, fileOf, runAt, sweep };
}

test("a screenshot comes back as it was sent, newest first", async () => {
  const { db, project, deps, keyId } = await screens();
  const first = await addScreenshot(deps, project, keyId, pictureOf(320, 200, 1), program);
  const second = await addScreenshot(deps, project, keyId, pictureOf(640, 400, 2), {
    actorId: null,
    now: later,
  });

  expect(await listScreenshots(db, project, keyId)).toEqual([second, first]);
  expect(second).toMatchObject({
    name: "screen-2.png",
    contentType: "image/png",
    size: 40,
    width: 640,
    height: 400,
    description: null,
  });
  const { about, file } = await readScreenshot(deps, project, first.id);
  expect(about).toEqual(first);
  expect(file.bytes).toEqual(pictureOf(320, 200, 1).bytes);
});

test("another project does not reach it, not even by its id", async () => {
  const { db, project, workspaceId, deps, keyId, fileOf } = await screens();
  const other = await createProject(
    db,
    { workspaceId, name: "Other", sourceLang: "en", fileFormat: "json-flat", languages: ["vi"] },
    now,
  );
  const { id } = await addScreenshot(deps, project, keyId, pictureOf(), program);

  await expect(readScreenshot(deps, other, id)).rejects.toMatchObject({ status: 404 });
  await expect(deleteScreenshot(deps, other, id)).rejects.toMatchObject({ status: 404 });
  await expect(listScreenshots(db, other, keyId)).rejects.toMatchObject({ status: 404 });
  await expect(addScreenshot(deps, other, keyId, pictureOf(), program)).rejects.toMatchObject({
    status: 404,
  });
  expect(await fileOf(id)).not.toBeNull();
});

test("a key takes no more than it may, also when they arrive at the same moment", async () => {
  const { db, project, deps, keyId } = await screens();
  const sent = await Promise.allSettled(
    Array.from({ length: PICTURES_PER_KEY + 3 }, (_, mark) =>
      addScreenshot(deps, project, keyId, pictureOf(10, 10, mark), program),
    ),
  );

  expect(sent.filter(({ status }) => status === "fulfilled")).toHaveLength(PICTURES_PER_KEY);
  expect(await listScreenshots(db, project, keyId)).toHaveLength(PICTURES_PER_KEY);
  expect(await db.select().from(screenshot)).toHaveLength(PICTURES_PER_KEY);
  await expect(addScreenshot(deps, project, keyId, pictureOf(), program)).rejects.toMatchObject({
    status: 409,
  });
});

test("a deleted screenshot takes its file with it", async () => {
  const { db, project, deps, keyId, fileOf } = await screens();
  const { id } = await addScreenshot(deps, project, keyId, pictureOf(), program);

  await deleteScreenshot(deps, project, id);

  expect(await fileOf(id)).toBeNull();
  expect(await db.select().from(screenshot)).toEqual([]);
  await expect(readScreenshot(deps, project, id)).rejects.toMatchObject({ status: 404 });
});

test("a key in the trash hides its screenshots, and gives them back", async () => {
  const { db, project, deps, keyId, actorId, sweep } = await screens();
  const { id } = await addScreenshot(deps, project, keyId, pictureOf(), program);
  await deleteKey(db, project, keyId, actorId, now);

  await expect(readScreenshot(deps, project, id)).rejects.toMatchObject({ status: 404 });
  await sweep(later);
  await restoreKeys(db, project, [keyId], actorId, later);

  expect((await readScreenshot(deps, project, id)).about.id).toBe(id);
});

test("the files of a key that is deleted for good go with the next sweep", async () => {
  const { db, project, deps, keyId, actorId, fileOf, sweep } = await screens();
  const { id } = await addScreenshot(deps, project, keyId, pictureOf(), program);
  await deleteKey(db, project, keyId, actorId, now);
  await purgeKeys(db, project, [keyId]);

  await sweep(later);

  expect(await fileOf(id)).toBeNull();
  expect(await db.select().from(screenshot)).toEqual([]);
});

test("a deleted project leaves no picture behind", async () => {
  const { db, project, deps, keyId, fileOf, runAt } = await screens();
  const { id } = await addScreenshot(deps, project, keyId, pictureOf(), program);

  await deleteProject(db, project, project.name, now);
  await runAt(now);

  expect(await fileOf(id)).toBeNull();
  expect(await db.select().from(screenshot)).toEqual([]);
});

test("an upload that never ended is cleared away, one that is under way is not", async () => {
  const { db, project, deps, keyId, sweep } = await screens((real) => ({
    ...real,
    put: async (path, file) => {
      await real.put(path, file);
      throw new Error("the worker stopped");
    },
  }));
  await expect(addScreenshot(deps, project, keyId, pictureOf(), program)).rejects.toThrow();

  await sweep(new Date(now.getTime() + HOUR / 2));
  const [left] = await db.select().from(screenshot);
  expect(left).toMatchObject({ keyId: null });
  expect(await listScreenshots(db, project, keyId)).toEqual([]);
  await sweep(new Date(now.getTime() + 2 * HOUR));
  expect(await db.select().from(screenshot)).toEqual([]);
});

test("a key that is deleted while its picture arrives keeps no file", async () => {
  const fixture = await createProjectFixture();
  const { db, project, actorId } = fixture;
  const real = await createTestStorage();
  const key = await createKey(db, project, { name: "pay", sourceText: "Pay" }, actorId, now);
  const paths: string[] = [];
  const storage: FileStorage = {
    ...real,
    put: async (path, file) => {
      paths.push(path);
      await real.put(path, file);
      await db.delete(stringKey).where(eq(stringKey.id, key.id));
    },
  };

  await expect(
    addScreenshot({ db, storage }, project, key.id, pictureOf(), program),
  ).rejects.toMatchObject({ status: 404 });

  expect(paths).toHaveLength(1);
  for (const path of paths) expect(await real.get(path)).toBeNull();
});
