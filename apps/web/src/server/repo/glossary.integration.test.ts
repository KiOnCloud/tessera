import { expect, test } from "vitest";
import { addWorkspace, createProjectFixture, now } from "../../../test/project-fixture";
import { createTerm, deleteTerm, listGlossary, type TermInput, updateTerm } from "./glossary";
import { createProject } from "./projects";

const keep: TermInput = {
  term: "Kopi Club",
  kind: "keep",
  caseSensitive: true,
  note: "Brand name",
  translations: {},
};
const pickup: TermInput = {
  term: "pickup",
  kind: "translate",
  caseSensitive: false,
  note: null,
  translations: { vi: "nhận tại quầy", ja: "店頭受け取り" },
};

test("the glossary lists kept terms and fixed translations in order", async () => {
  const { db, project } = await createProjectFixture();

  await createTerm(db, project, pickup);
  await createTerm(db, project, keep);

  expect(await listGlossary(db, project)).toMatchObject([
    { term: "Kopi Club", kind: "keep", caseSensitive: true, note: "Brand name", translations: {} },
    {
      term: "pickup",
      kind: "translate",
      caseSensitive: false,
      note: null,
      translations: { vi: "nhận tại quầy", ja: "店頭受け取り" },
    },
  ]);
});

test("a term is trimmed, and blank or foreign translations are left out", async () => {
  const { db, project } = await createProjectFixture(["vi"]);

  const created = await createTerm(db, project, {
    ...pickup,
    term: "  pickup ",
    note: "  ",
    translations: { vi: " nhận tại quầy ", ja: "店頭受け取り", de: "" },
  });

  expect(created).toMatchObject({
    term: "pickup",
    note: null,
    translations: { vi: "nhận tại quầy" },
  });
  expect((await listGlossary(db, project))[0]?.translations).toEqual({ vi: "nhận tại quầy" });
});

test("a kept term stores no translations", async () => {
  const { db, project } = await createProjectFixture();

  await createTerm(db, project, { ...keep, translations: { vi: "Câu lạc bộ Kopi" } });

  expect((await listGlossary(db, project))[0]?.translations).toEqual({});
});

test("an empty term and a repeated term are refused", async () => {
  const { db, project } = await createProjectFixture();
  await createTerm(db, project, keep);

  await expect(createTerm(db, project, { ...keep, term: "   " })).rejects.toMatchObject({
    status: 400,
  });
  await expect(createTerm(db, project, keep)).rejects.toMatchObject({
    status: 409,
    message: '"Kopi Club" is already in the glossary.',
  });
  expect(await listGlossary(db, project)).toHaveLength(1);
});

test("editing a term replaces its rule and its translations together", async () => {
  const { db, project } = await createProjectFixture();
  const created = await createTerm(db, project, pickup);

  await updateTerm(db, project, created.id, {
    ...pickup,
    term: "pick-up",
    note: "Counter collection",
    translations: { vi: "lấy tại quầy" },
  });
  expect(await listGlossary(db, project)).toMatchObject([
    { id: created.id, term: "pick-up", note: "Counter collection" },
  ]);
  expect((await listGlossary(db, project))[0]?.translations).toEqual({ vi: "lấy tại quầy" });

  await updateTerm(db, project, created.id, { ...pickup, kind: "keep" });
  expect((await listGlossary(db, project))[0]).toMatchObject({ kind: "keep", translations: {} });
});

test("a term cannot be renamed to one that exists", async () => {
  const { db, project } = await createProjectFixture();
  await createTerm(db, project, keep);
  const created = await createTerm(db, project, pickup);

  await expect(
    updateTerm(db, project, created.id, { ...pickup, term: "Kopi Club" }),
  ).rejects.toMatchObject({ status: 409 });
  await updateTerm(db, project, created.id, { ...pickup, note: "same name is fine" });
});

test("deleting a term removes it and its translations", async () => {
  const { db, project } = await createProjectFixture();
  const created = await createTerm(db, project, pickup);

  await deleteTerm(db, project, created.id);

  expect(await listGlossary(db, project)).toEqual([]);
  await expect(deleteTerm(db, project, created.id)).rejects.toMatchObject({ status: 404 });
});

test("a term of another project cannot be seen, edited or deleted", async () => {
  const { db, project } = await createProjectFixture();
  const otherWorkspaceId = await addWorkspace(db, "Other");
  const other = await createProject(
    db,
    {
      workspaceId: otherWorkspaceId,
      name: "Other",
      sourceLang: "en",
      fileFormat: "arb",
      languages: ["vi"],
    },
    now,
  );
  const created = await createTerm(db, project, pickup);

  expect(await listGlossary(db, other)).toEqual([]);
  await expect(updateTerm(db, other, created.id, keep)).rejects.toMatchObject({ status: 404 });
  await expect(deleteTerm(db, other, created.id)).rejects.toMatchObject({ status: 404 });
  expect(await listGlossary(db, project)).toHaveLength(1);
});
