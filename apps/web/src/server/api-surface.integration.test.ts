import * as schemas from "@tessera/core/api-schemas";
import { type AnySchema, problemsWith } from "@tessera/core/json-schema";
import { expect, test } from "vitest";
import { createProjectFixture, later, now, withoutAi } from "../../test/project-fixture";
import {
  addKey,
  changeKey,
  readKey,
  readKeys,
  readSuggestions,
  readTagsInUse,
  readVersions,
  writeTranslation,
} from "./api-keys";
import {
  bringBack,
  changeMany,
  deleteForGood,
  readOperations,
  readTrash,
  undoChange,
} from "./api-many";
import { addTerm, changeFinding, proofreadTexts, readGlossary, replaceTerm } from "./api-quality";
import { readFindings } from "./api-v1";
import { EVERYTHING } from "./authz";
import { deleteKey } from "./repo/strings";

const program = { actorId: null, access: EVERYTHING, now };
const asked = (query: Record<string, string> = {}) => new URLSearchParams(query);

function inContract<Answer>(answer: Answer, schema: AnySchema): Answer {
  expect(problemsWith(answer, schema.json, schema.names)).toEqual([]);
  return answer;
}

async function twoKeys() {
  const fixture = await createProjectFixture();
  const { db, project } = fixture;
  const empty = await addKey(
    db,
    project,
    { key: "cart.empty", sourceText: "Your cart is empty", tags: ["cart", "ios"] },
    program,
  );
  const greeting = await addKey(
    db,
    project,
    { key: "home.greeting", sourceText: "Hello, {{name}}", context: "Top of the home page" },
    program,
  );
  return { ...fixture, empty, greeting };
}

test("a program adds a key, reads it by name or id, changes it and sees who is asked to review again", async () => {
  const { db, project, empty } = await twoKeys();

  expect(inContract(empty, schemas.keyEntry)).toMatchObject({
    key: "cart.empty",
    namespace: "default",
    tags: ["cart", "ios"],
    translations: {},
    openThreads: 0,
  });
  const at = { keyId: empty.id, lang: "vi" };
  await writeTranslation(db, project, at, { text: "Giỏ trống", status: "approved" }, program);

  const changed = inContract(
    await changeKey(db, project, empty.id, { sourceText: "Nothing here", tags: ["web"] }, program),
    schemas.keyChanged,
  );

  expect(changed).toMatchObject({
    sentBackToReview: 1,
    key: { sourceText: "Nothing here", tags: ["web"], translations: { vi: { stale: true } } },
  });
  expect(await readKey(db, project, empty.id)).toEqual(changed.key);
  expect(await readKeys(db, project, asked({ key: "cart.empty" }))).toEqual({
    keys: [changed.key],
    nextCursor: null,
  });
  expect(await readKeys(db, project, asked({ key: "cart" }))).toEqual({
    keys: [],
    nextCursor: null,
  });
});

test("a change leaves out what the request leaves out", async () => {
  const { db, project, greeting } = await twoKeys();

  const { key } = await changeKey(db, project, greeting.id, { maxLength: 40 }, program);

  expect(key).toEqual({ ...greeting, maxLength: 40 });
  expect((await changeKey(db, project, greeting.id, { context: null }, program)).key).toMatchObject(
    { context: null, maxLength: 40 },
  );
});

test("the list filters as the board does and goes on from its cursor", async () => {
  const { db, project, empty } = await twoKeys();

  const first = inContract(await readKeys(db, project, asked({ limit: "1" })), schemas.keys);
  const second = await readKeys(db, project, asked({ limit: "1", cursor: first.nextCursor ?? "" }));

  expect([...first.keys, ...second.keys].map(({ key }) => key)).toEqual([
    "cart.empty",
    "home.greeting",
  ]);
  const names = async (query: Record<string, string>) =>
    (await readKeys(db, project, asked(query))).keys.map(({ key }) => key);
  expect(await names({ tags: "ios" })).toEqual(["cart.empty"]);
  expect(await names({ search: "Hello" })).toEqual(["home.greeting"]);
  await writeTranslation(
    db,
    project,
    { keyId: empty.id, lang: "vi" },
    { text: "Giỏ trống", status: "review" },
    program,
  );
  expect(await names({ status: "missing", languages: "vi" })).toEqual(["home.greeting"]);
});

test.each([
  ["a cursor that is not one", { cursor: "next" }],
  ["a page that is too large", { limit: "500" }],
  ["a page size that is not a number", { limit: "many" }],
  ["an unknown status", { status: "done" }],
])("%s is refused", async (_what, query) => {
  const { db, project } = await createProjectFixture();

  await expect(readKeys(db, project, asked(query))).rejects.toThrow();
});

test("a translation is written for review, approved as it is, and keeps its history", async () => {
  const { db, project, greeting } = await twoKeys();
  const at = { keyId: greeting.id, lang: "vi" };

  const draft = await writeTranslation(
    db,
    project,
    at,
    { text: "Chào {{name}}", status: "review" },
    program,
  );
  const approved = await writeTranslation(
    db,
    project,
    at,
    { status: "approved" },
    { ...program, now: later },
  );

  expect(inContract(draft, schemas.translationSaved).translation.status).toBe("review");
  expect(inContract(approved, schemas.translationSaved)).toEqual({
    lang: "vi",
    translation: { text: "Chào {{name}}", status: "approved", origin: "human", stale: false },
  });
  const versions = inContract(await readVersions(db, project, at), schemas.history);
  expect(versions.entries.map(({ status }) => status)).toEqual(["approved", "review"]);
});

test("approving a text with an error is refused and nothing is written", async () => {
  const { db, project, greeting } = await twoKeys();
  const at = { keyId: greeting.id, lang: "vi" };

  await expect(
    writeTranslation(db, project, at, { text: "Chào bạn", status: "approved" }, program),
  ).rejects.toMatchObject({ status: 422 });

  expect((await readKey(db, project, greeting.id)).translations).toEqual({});
});

test("one request changes many strings, a dry run changes none, and an undo takes it back", async () => {
  const { db, project, empty, greeting } = await twoKeys();
  for (const { id } of [empty, greeting]) {
    await writeTranslation(
      db,
      project,
      { keyId: id, lang: "vi" },
      { text: "Chào {{name}}", status: "review" },
      program,
    );
  }
  const approve = { action: "approve", filter: {}, languages: ["vi"] };

  const tried = await changeMany(db, project, { ...approve, dryRun: true }, program);
  const done = inContract(await changeMany(db, project, approve, program), schemas.bulk);

  expect(tried).toMatchObject({ dryRun: true, changed: 1, skipped: { "failed-check": 1 } });
  expect(done).toMatchObject({ dryRun: false, changed: 1, nextCursor: null });
  const listed = inContract(await readOperations(db, project, now), schemas.operations);
  expect(listed.operations).toMatchObject([{ id: done.operation, action: "approve", items: 1 }]);

  const undone = await undoChange(db, project, done.operation, program);

  expect(inContract(undone, schemas.undone)).toEqual({ restored: 1, kept: 0 });
  expect((await readKey(db, project, greeting.id)).translations.vi?.status).toBe("review");
});

test("tags are set on many keys and counted", async () => {
  const { db, project, empty, greeting } = await twoKeys();

  await changeMany(
    db,
    project,
    { action: "tag", keyIds: [empty.id, greeting.id], tags: ["release-2"] },
    program,
  );

  const { tags } = inContract(await readTagsInUse(db, project), schemas.tags);
  expect(tags).toContainEqual({ tag: "release-2", keys: 2 });
});

test.each([
  ["neither keys nor a filter", { action: "approve" }],
  ["both keys and a filter", { action: "approve", keyIds: ["a"], filter: {} }],
  ["an unknown action", { action: "translate", filter: {} }],
  ["tagging without a tag", { action: "tag", filter: {} }],
])("a request to change many strings with %s is refused", async (_what, body) => {
  const { db, project } = await createProjectFixture();

  await expect(changeMany(db, project, body, program)).rejects.toThrow();
});

test("a deleted key waits in the trash, comes back, and is gone only when purged", async () => {
  const { db, project, empty } = await twoKeys();
  await deleteKey(db, project, empty.id, null, now);

  const trash = inContract(await readTrash(db, project), schemas.trash);
  expect(trash).toMatchObject({ total: 1, keys: [{ id: empty.id, key: "cart.empty" }] });

  expect(await bringBack(db, project, { keyIds: [empty.id] }, program)).toEqual({ restored: 1 });
  expect(await deleteForGood(db, project, { keyIds: [empty.id] })).toEqual({ purged: 0 });
  expect(await readKey(db, project, empty.id)).toMatchObject({ key: "cart.empty" });

  await deleteKey(db, project, empty.id, null, now);
  expect(await deleteForGood(db, project, { keyIds: [empty.id] })).toEqual({ purged: 1 });
  expect((await readTrash(db, project)).total).toBe(0);
});

test("a glossary term is added, replaced and listed", async () => {
  const { db, project } = await createProjectFixture();

  const term = inContract(
    await addTerm(db, project, { term: "Cart", kind: "translate", translations: { vi: "Giỏ" } }),
    schemas.term,
  );
  const replaced = await replaceTerm(db, project, term.id, { term: "Cart", kind: "keep" });

  expect(replaced).toMatchObject({ id: term.id, kind: "keep", caseSensitive: false });
  expect(inContract(await readGlossary(db, project), schemas.glossary)).toEqual({
    terms: [replaced],
  });
});

test("a finding is ignored with its detail and reported again", async () => {
  const { db, project, empty } = await twoKeys();
  await writeTranslation(
    db,
    project,
    { keyId: empty.id, lang: "vi" },
    { text: "Giỏ hàng trống ", status: "review" },
    program,
  );
  const findings = async () =>
    inContract(await readFindings(db, project, asked({ lang: "vi" })), schemas.checks).findings;
  const before = await findings();
  const [found] = before.filter(({ check }) => check === "edge-spaces");
  const ref = {
    keyId: found?.keyId,
    lang: found?.lang,
    check: found?.check,
    detail: found?.detail,
  };

  await changeFinding(db, project, { ...ref, ignored: true }, program);
  expect((await findings()).map(({ check }) => check)).not.toContain("edge-spaces");

  await changeFinding(db, project, { ...ref, ignored: false }, program);
  expect(await findings()).toEqual(before);
});

test("proofreading counts what it would read, in the languages it is asked for", async () => {
  const { db, project, empty } = await twoKeys();
  const count = async (body: object) =>
    inContract(
      await proofreadTexts({ db, ai: withoutAi }, project, { ...body, dryRun: true }, program),
      schemas.proofread,
    ).left;
  const before = await count({});
  await writeTranslation(
    db,
    project,
    { keyId: empty.id, lang: "vi" },
    { text: "Giỏ trống", status: "review" },
    program,
  );
  expect(await count({})).toBe(before + 1);
  expect(await count({ skip: before + 1 })).toBe(0);
  expect(await count({ languages: ["ja"] })).toBe(0);
  await expect(proofreadTexts({ db, ai: withoutAi }, project, {}, program)).rejects.toMatchObject({
    status: 503,
  });
  await expect(
    proofreadTexts(
      { db, ai: withoutAi },
      project,
      { languages: ["vi"], dryRun: true },
      { ...program, access: { permission: "translate", languages: ["ja"] } },
    ),
  ).rejects.toMatchObject({ status: 403 });
});

test("translation memory suggests what a like text was translated as", async () => {
  const { db, project, empty } = await twoKeys();
  await writeTranslation(
    db,
    project,
    { keyId: empty.id, lang: "vi" },
    { text: "Giỏ trống", status: "approved" },
    program,
  );
  const like = await addKey(
    db,
    project,
    { key: "cart.empty.again", sourceText: "Your cart is empty!" },
    program,
  );

  const { suggestions } = inContract(
    await readSuggestions(db, project, { keyId: like.id, lang: "vi" }),
    schemas.suggestions,
  );

  expect(suggestions).toMatchObject([
    { text: "Giỏ trống", from: { kind: "key", key: "cart.empty" } },
  ]);
});

test("a key of another project is not found", async () => {
  const { empty } = await twoKeys();
  const other = await createProjectFixture();

  await expect(readKey(other.db, other.project, empty.id)).rejects.toMatchObject({ status: 404 });
  await expect(
    changeKey(other.db, other.project, empty.id, { sourceText: "Mine" }, program),
  ).rejects.toMatchObject({ status: 404 });
});

test("a language the project does not have is refused", async () => {
  const { db, project, empty } = await twoKeys();
  const at = { keyId: empty.id, lang: "fr" };

  await expect(
    writeTranslation(db, project, at, { text: "Vide", status: "review" }, program),
  ).rejects.toThrow();
  await expect(readVersions(db, project, at)).rejects.toThrow();
});
