import { createTestDb } from "tessera:test-db";
import { expect, test } from "vitest";
import { addWorkspace, now } from "../../../test/project-fixture";
import {
  addProjectLanguage,
  createProject,
  listProjects,
  MAX_TARGET_LANGUAGES,
  removeProjectLanguage,
  renameProject,
} from "./projects";

const demo = { name: "Demo", sourceLang: "en", fileFormat: "json-flat" } as const;

async function setup() {
  const db = await createTestDb();
  const workspaceId = await addWorkspace(db, "Acme");
  return { db, workspaceId };
}

const findBySlug = async (
  db: Awaited<ReturnType<typeof setup>>["db"],
  workspaceId: string,
  slug: string,
) => (await listProjects(db, workspaceId)).find((entry) => entry.slug === slug) ?? null;

async function reload(db: Awaited<ReturnType<typeof setup>>["db"], workspaceId: string) {
  const found = await findBySlug(db, workspaceId, "demo");
  if (found === null) throw new Error("the demo project is missing");
  return found;
}

test("a project keeps its source language, format and target languages in order", async () => {
  const { db, workspaceId } = await setup();

  const created = await createProject(
    db,
    { ...demo, workspaceId, languages: ["vi", "ja", "vi"] },
    now,
  );

  expect(created).toMatchObject({ slug: "demo", languages: ["vi", "ja"] });
  expect(await findBySlug(db, workspaceId, "demo")).toEqual(created);
});

test("a project can start with no target language", async () => {
  const { db, workspaceId } = await setup();

  await createProject(db, { ...demo, workspaceId, languages: [] }, now);

  expect(await listProjects(db, workspaceId)).toMatchObject([{ name: "Demo", languages: [] }]);
});

test("two projects with the same name get different slugs", async () => {
  const { db, workspaceId } = await setup();

  const first = await createProject(db, { ...demo, workspaceId, languages: [] }, now);
  const second = await createProject(db, { ...demo, workspaceId, languages: [] }, now);

  expect([first.slug, second.slug]).toEqual(["demo", "demo-2"]);
});

test("the source language cannot be a target language", async () => {
  const { db, workspaceId } = await setup();

  await expect(
    createProject(db, { ...demo, workspaceId, languages: ["vi", "EN"] }, now),
  ).rejects.toMatchObject({
    status: 400,
    message: "en is the source language, so it cannot also be a target language.",
  });
  expect(await listProjects(db, workspaceId)).toEqual([]);
});

test("a project refuses more target languages than one query can filter on", async () => {
  const { db, workspaceId } = await setup();
  const languages = Array.from(
    { length: MAX_TARGET_LANGUAGES + 1 },
    (_, index) => `x${String.fromCharCode(97 + (index % 26))}-${index}`,
  );

  await expect(createProject(db, { ...demo, workspaceId, languages }, now)).rejects.toMatchObject({
    status: 400,
  });
});

test("target languages are added at the end and removed by name", async () => {
  const { db, workspaceId } = await setup();
  await createProject(db, { ...demo, workspaceId, languages: ["vi"] }, now);

  await addProjectLanguage(db, await reload(db, workspaceId), "ja");
  await addProjectLanguage(db, await reload(db, workspaceId), "de");
  expect((await reload(db, workspaceId)).languages).toEqual(["vi", "ja", "de"]);

  await removeProjectLanguage(db, await reload(db, workspaceId), "ja");
  await addProjectLanguage(db, await reload(db, workspaceId), "es");
  expect((await reload(db, workspaceId)).languages).toEqual(["vi", "de", "es"]);
});

test("adding a language twice, or removing one that is not there, is refused", async () => {
  const { db, workspaceId } = await setup();
  const created = await createProject(db, { ...demo, workspaceId, languages: ["vi"] }, now);

  await expect(addProjectLanguage(db, created, "VI")).rejects.toMatchObject({ status: 409 });
  await expect(addProjectLanguage(db, created, "en")).rejects.toMatchObject({ status: 400 });
  await expect(removeProjectLanguage(db, created, "ja")).rejects.toMatchObject({ status: 404 });
});

test("renaming a project keeps its address", async () => {
  const { db, workspaceId } = await setup();
  const created = await createProject(db, { ...demo, workspaceId, languages: [] }, now);

  await renameProject(db, created, "  Kopi mobile ");

  expect(await findBySlug(db, workspaceId, "demo")).toMatchObject({ name: "Kopi mobile" });
});

test("one workspace never sees or changes another workspace's project", async () => {
  const { db, workspaceId } = await setup();
  const otherWorkspaceId = await addWorkspace(db, "Other");
  const created = await createProject(db, { ...demo, workspaceId, languages: ["vi"] }, now);

  expect(await listProjects(db, otherWorkspaceId)).toEqual([]);
  expect(await findBySlug(db, otherWorkspaceId, "demo")).toBeNull();

  await renameProject(db, { ...created, workspaceId: otherWorkspaceId }, "Taken over");
  expect(await findBySlug(db, workspaceId, "demo")).toMatchObject({ name: "Demo" });
});
