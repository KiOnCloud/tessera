import { createServerFn } from "@tanstack/react-start";
import { AuthzError, mayTranslate } from "../authz";
import { guarded } from "../guard";
import {
  fields,
  language,
  languageList,
  oneOf,
  optionalText,
  optionalWholeNumber,
  plainText,
  text,
} from "../input";
import { platform } from "../platform";
import { requireProject } from "../repo/projects";
import {
  approveTranslation,
  createKey,
  deleteKey,
  getHistory,
  getString,
  listStrings,
  MAX_PAGE_SIZE,
  saveTranslation,
  updateSource,
} from "../repo/strings";

const KEY_NAME_LENGTH = 200;
const TEXT_LENGTH = 10_000;
const CONTEXT_LENGTH = 1000;
const tileStatuses = ["missing", "review", "approved"] as const;

const slugOf = (body: Record<string, unknown>) => ({ slug: text(body.slug, "Project", 60) });
const keyOf = (body: Record<string, unknown>) => ({
  ...slugOf(body),
  keyId: text(body.keyId, "Key", 60),
});
const tileOf = (body: Record<string, unknown>) => ({
  ...keyOf(body),
  lang: language(body.lang, "Language"),
});
const sourceOf = (body: Record<string, unknown>) => ({
  sourceText: text(body.sourceText, "Source text", TEXT_LENGTH),
  context: optionalText(body.context, "Context", CONTEXT_LENGTH),
  maxLength: optionalWholeNumber(body.maxLength, "Maximum length", { min: 1, max: TEXT_LENGTH }),
});

function cursorOf(value: unknown) {
  if (value === undefined || value === null) return null;
  const cursor = fields(value);
  return {
    name: text(cursor.name, "Cursor", KEY_NAME_LENGTH),
    id: text(cursor.id, "Cursor", 60),
  };
}

export const listStringsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => {
    const body = fields(input);
    return {
      ...slugOf(body),
      status: body.status === undefined ? undefined : oneOf(body.status, tileStatuses, "Status"),
      languages:
        body.languages === undefined ? undefined : languageList(body.languages, "Languages"),
      search: optionalText(body.search, "Search", 200) ?? undefined,
      cursor: cursorOf(body.cursor),
      limit:
        optionalWholeNumber(body.limit, "Page size", { min: 1, max: MAX_PAGE_SIZE }) ?? undefined,
    };
  })
  .handler(
    guarded("string.list", async ({ data, membership }) => {
      const { slug, ...query } = data;
      const project = await requireProject(platform.db, membership.workspaceId, slug);
      return listStrings(platform.db, project, query);
    }),
  );

export const getStringFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => keyOf(fields(input)))
  .handler(
    guarded("string.list", async ({ data, membership }) => {
      const project = await requireProject(platform.db, membership.workspaceId, data.slug);
      return getString(platform.db, project, data.keyId);
    }),
  );

export const getHistoryFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => tileOf(fields(input)))
  .handler(
    guarded("string.list", async ({ data, membership }) => {
      const project = await requireProject(platform.db, membership.workspaceId, data.slug);
      return getHistory(platform.db, project, data);
    }),
  );

export const createKeyFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const body = fields(input);
    return {
      ...slugOf(body),
      name: text(body.name, "Key name", KEY_NAME_LENGTH).trim(),
      ...sourceOf(body),
    };
  })
  .handler(
    guarded("key.create", async ({ data, user, membership }) => {
      const { slug, ...key } = data;
      const project = await requireProject(platform.db, membership.workspaceId, slug);
      return createKey(platform.db, project, key, user.id, new Date());
    }),
  );

export const updateSourceFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const body = fields(input);
    return { keyId: text(body.keyId, "Key", 60), ...sourceOf(body) };
  })
  .handler(
    guarded("key.update", ({ data, user, membership }) =>
      updateSource(platform.db, membership.workspaceId, data, user.id, new Date()),
    ),
  );

export const deleteKeyFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({ keyId: text(fields(input).keyId, "Key", 60) }))
  .handler(
    guarded("key.delete", ({ data, membership }) =>
      deleteKey(platform.db, membership.workspaceId, data.keyId, new Date()),
    ),
  );

export const saveTranslationFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const body = fields(input);
    return { ...tileOf(body), text: plainText(body.text, "Translation", TEXT_LENGTH) };
  })
  .handler(
    guarded("translation.save", async ({ data, user, membership }) => {
      if (!mayTranslate(membership, data.lang)) {
        throw new AuthzError(403, `You are not assigned to translate ${data.lang}.`);
      }
      const project = await requireProject(platform.db, membership.workspaceId, data.slug);
      return saveTranslation(platform.db, project, data, user.id, new Date());
    }),
  );

export const approveTranslationFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const body = fields(input);
    return {
      ...tileOf(body),
      text: body.text === undefined ? undefined : plainText(body.text, "Translation", TEXT_LENGTH),
    };
  })
  .handler(
    guarded("translation.approve", async ({ data, user, membership }) => {
      const project = await requireProject(platform.db, membership.workspaceId, data.slug);
      return approveTranslation(
        platform.db,
        project,
        data,
        { allowed: mayTranslate(membership, data.lang) },
        user.id,
        new Date(),
      );
    }),
  );
