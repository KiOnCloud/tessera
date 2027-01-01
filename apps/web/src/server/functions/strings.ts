import { createServerFn } from "@tanstack/react-start";
import { AuthzError, mayTranslate } from "../authz";
import { guarded } from "../guard";
import {
  cursorOf,
  fields,
  language,
  languageList,
  namespaceOf,
  oneOf,
  optionalNamespace,
  optionalText,
  optionalWholeNumber,
  plainText,
  tagFilter,
  tagList,
  text,
} from "../input";
import { platform } from "../platform";
import { listNamespaces } from "../repo/namespaces";
import { fillFromMemory } from "../repo/operations";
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
import { listTags, replaceKeyTags } from "../repo/tags";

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

export const listStringsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => {
    const body = fields(input);
    return {
      ...slugOf(body),
      status: body.status === undefined ? undefined : oneOf(body.status, tileStatuses, "Status"),
      languages:
        body.languages === undefined ? undefined : languageList(body.languages, "Languages"),
      search: optionalText(body.search, "Search", 200) ?? undefined,
      tags: tagFilter(body.tags),
      namespace: optionalNamespace(body.namespace),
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
      namespace: namespaceOf(body.namespace),
      ...sourceOf(body),
      tags: body.tags === undefined ? [] : tagList(body.tags),
    };
  })
  .handler(
    guarded("key.create", async ({ data, user, membership }) => {
      const { slug, tags, ...key } = data;
      const project = await requireProject(platform.db, membership.workspaceId, slug);
      const created = await createKey(platform.db, project, key, user.id, new Date());
      await replaceKeyTags(platform.db, project, created.id, tags);
      await fillFromMemory(platform.db, project, [created.id], {
        actorId: user.id,
        now: new Date(),
      });
      return created;
    }),
  );

export const setKeyTagsFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const body = fields(input);
    return { ...keyOf(body), tags: tagList(body.tags) };
  })
  .handler(
    guarded("key.update", async ({ data, membership }) => {
      const project = await requireProject(platform.db, membership.workspaceId, data.slug);
      const key = await getString(platform.db, project, data.keyId);
      await replaceKeyTags(platform.db, project, key.id, data.tags);
    }),
  );

export const listTagsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => slugOf(fields(input)))
  .handler(
    guarded("string.list", async ({ data, membership }) => {
      const project = await requireProject(platform.db, membership.workspaceId, data.slug);
      return listTags(platform.db, project);
    }),
  );

export const listNamespacesFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => slugOf(fields(input)))
  .handler(
    guarded("string.list", async ({ data, membership }) => {
      const project = await requireProject(platform.db, membership.workspaceId, data.slug);
      return listNamespaces(platform.db, project);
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
