import { expect, test } from "vitest";
import { createProjectFixture, now, programAt } from "../../test/project-fixture";
import { exportFile, importFile, readStatus } from "./api-v1";
import { getHistory, listStrings } from "./repo/strings";

const source =
  '{\n  "cart.empty": "Your cart is empty",\n  "home.greeting": "Hello, {{name}}"\n}\n';
const vietnamese =
  '{\n  "cart.empty": "Giỏ hàng trống",\n  "home.greeting": "Xin chào, {{name}}"\n}\n';
const none = new URLSearchParams();
const full = ["read", "write"] as const;
const dryRun = new URLSearchParams({ dryRun: "1" });
const sourceBody = { kind: "source", filename: "en.json", text: source };
const viBody = (status: string, text = vietnamese) => ({
  kind: "translation",
  filename: "vi.json",
  lang: "vi",
  status,
  text,
});

test("a dry run reports what an import would change and writes nothing", async () => {
  const { db, project } = await createProjectFixture();

  const answer = await importFile(db, project, sourceBody, dryRun, full, programAt(now));

  expect(answer).toMatchObject({
    dryRun: true,
    preview: {
      kind: "source",
      format: "json-flat",
      added: { total: 2, items: ["cart.empty", "home.greeting"] },
      changed: { total: 0 },
      removed: { total: 0 },
    },
  });
  expect((await listStrings(db, project)).rows).toEqual([]);
  expect(await readStatus(db, project)).toMatchObject({ keys: 0 });
});

test("an import without the dry run writes the keys, and the same file again changes nothing", async () => {
  const { db, project } = await createProjectFixture();

  expect(await importFile(db, project, sourceBody, none, full, programAt(now))).toEqual({
    dryRun: false,
    result: {
      kind: "source",
      added: 2,
      changed: 0,
      contextChanged: 0,
      deleted: 0,
      sentBackToReview: 0,
      filledFromMemory: 0,
    },
  });
  expect(await importFile(db, project, sourceBody, none, full, programAt(now))).toMatchObject({
    result: { added: 0, changed: 0 },
  });
  expect((await listStrings(db, project)).rows.map((row) => row.name)).toEqual([
    "cart.empty",
    "home.greeting",
  ]);
});

test("translations imported through the API carry no person in their history and still pass the checks", async () => {
  const { db, project } = await createProjectFixture();
  await importFile(db, project, sourceBody, none, full, programAt(now));
  const broken = vietnamese.replace("{{name}}", "bạn");

  const answer = await importFile(
    db,
    project,
    viBody("approved", broken),
    none,
    full,
    programAt(now),
  );

  expect(answer).toMatchObject({
    dryRun: false,
    result: { kind: "translation", added: 2, heldForReview: 1 },
  });
  const rows = (await listStrings(db, project)).rows;
  expect(rows.map((row) => row.tiles.vi?.status)).toEqual(["approved", "review"]);
  const greeting = rows.find((row) => row.name === "home.greeting");
  expect(await getHistory(db, project, { keyId: greeting?.id ?? "", lang: "vi" })).toMatchObject([
    { origin: "import", actor: null, status: "review" },
  ]);
});

test("status lists the project and the coverage of each language", async () => {
  const { db, project } = await createProjectFixture();
  await importFile(db, project, sourceBody, none, full, programAt(now));
  await importFile(db, project, viBody("approved"), none, full, programAt(now));

  expect(await readStatus(db, project)).toEqual({
    project: {
      name: "Demo",
      slug: project.slug,
      sourceLang: "en",
      fileFormat: "json-flat",
      languages: ["vi", "ja"],
      namespaces: ["default"],
      about: null,
      notes: {},
    },
    keys: 2,
    coverage: [
      { lang: "vi", total: 2, approved: 2, review: 0, missing: 0, percent: 100 },
      { lang: "ja", total: 2, approved: 0, review: 0, missing: 2, percent: 0 },
    ],
  });
});

test("an export returns the file of one language as it was imported, and leaves out what is missing", async () => {
  const { db, project } = await createProjectFixture();
  await importFile(db, project, sourceBody, none, full, programAt(now));
  await importFile(db, project, viBody("review"), none, full, programAt(now));
  const onlyGreeting = '{\n  "home.greeting": "こんにちは、{{name}}"\n}\n';
  await importFile(
    db,
    project,
    {
      kind: "translation",
      filename: "ja.json",
      lang: "ja",
      status: "approved",
      text: onlyGreeting,
    },
    none,
    full,
    programAt(now),
  );
  const exported = (query: Record<string, string>) =>
    exportFile(db, project, new URLSearchParams(query));

  expect(await exported({ lang: "en" })).toMatchObject({ name: "en.json", data: source });
  expect(await exported({ lang: "vi" })).toMatchObject({ name: "vi.json", data: vietnamese });
  expect(await exported({ lang: "ja" })).toMatchObject({ name: "ja.json", data: onlyGreeting });
  expect((await exported({ lang: "vi", approvedOnly: "1" })).data).toBe("{}\n");
  expect((await exported({ lang: "ja", missing: "empty" })).data).toBe(
    '{\n  "cart.empty": "",\n  "home.greeting": "こんにちは、{{name}}"\n}\n',
  );
});

test("a request the API cannot read is refused with a reason", async () => {
  const { db, project } = await createProjectFixture();
  const refused = (run: Promise<unknown>, message: string) =>
    expect(run).rejects.toMatchObject({ status: 400, message });

  await refused(
    importFile(db, project, "text", none, full, programAt(now)),
    "The request body must be an object.",
  );
  await refused(
    importFile(db, project, { ...sourceBody, kind: "glossary" }, none, full, programAt(now)),
    "Kind of file must be one of: source, translation, every-language.",
  );
  await refused(
    exportFile(db, project, none),
    "Say which language to export with ?lang=, for example ?lang=vi.",
  );
  await refused(
    exportFile(db, project, new URLSearchParams({ lang: "de" })),
    "de is not a language of Demo.",
  );
  await expect(
    importFile(db, project, { ...sourceBody, text: '{ "a": 1 ' }, dryRun, full, programAt(now)),
  ).rejects.toMatchObject({ status: 400 });
});

test("a key that may only translate pushes translations and never the source", async () => {
  const { db, project } = await createProjectFixture();
  await importFile(db, project, sourceBody, none, full, programAt(now));

  await expect(
    importFile(db, project, sourceBody, none, ["read", "translate"], programAt(now)),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    importFile(db, project, viBody("review"), none, ["translate"], programAt(now)),
  ).resolves.toMatchObject({ result: { kind: "translation" } });
  await expect(
    importFile(db, project, viBody("review"), none, ["read"], programAt(now)),
  ).rejects.toMatchObject({ status: 403 });
});
