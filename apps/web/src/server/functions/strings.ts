import { createServerFn } from "@tanstack/react-start";
import {
  CONTEXT_LENGTH,
  KEY_NAME_LENGTH,
  KEYS_PER_PAGE,
  SEARCH_LENGTH,
  TEXT_LENGTH,
} from "@tessera/core/api";
import { TILE_STATUSES } from "@tessera/core/status";
import { mayTranslate, requireLanguage } from "../authz";
import { guardedProject } from "../guard";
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
  type ProjectInput,
  plainText,
  slugOf,
  tagFilter,
  tagList,
  text,
} from "../input";
import { platform } from "../platform";
import { completeNewKeys } from "../repo/auto-draft";
import { listNamespaces } from "../repo/namespaces";
import {
  approveTranslation,
  createKey,
  deleteKey,
  getHistory,
  getString,
  listStrings,
  saveTranslation,
  updateSource,
} from "../repo/strings";
import { listTags, replaceKeyTags } from "../repo/tags";

const keyOf = (input: ProjectInput) => ({
  ...slugOf(input),
  keyId: text(input.keyId, "field.key", 60),
});
const tileOf = (input: ProjectInput) => ({
  ...keyOf(input),
  lang: language(input.lang, "field.language"),
});
const sourceOf = (body: Record<string, unknown>) => ({
  sourceText: text(body.sourceText, "field.sourceText", TEXT_LENGTH),
  context: optionalText(body.context, "field.context", CONTEXT_LENGTH),
  maxLength: optionalWholeNumber(body.maxLength, "field.maxLength", { min: 1, max: TEXT_LENGTH }),
});

export const listStringsFn = createServerFn({ method: "GET" })
  .validator((input: ProjectInput) => {
    const body = fields(input);
    return {
      ...slugOf(input),
      status:
        body.status === undefined ? undefined : oneOf(body.status, TILE_STATUSES, "field.status"),
      languages:
        body.languages === undefined ? undefined : languageList(body.languages, "field.languages"),
      search: optionalText(body.search, "field.search", SEARCH_LENGTH) ?? undefined,
      tags: tagFilter(body.tags),
      namespace: optionalNamespace(body.namespace),
      comments:
        body.comments === undefined ? undefined : oneOf(body.comments, ["open"], "field.comment"),
      cursor: cursorOf(body.cursor),
      limit:
        optionalWholeNumber(body.limit, "field.pageSize", { min: 1, max: KEYS_PER_PAGE }) ??
        undefined,
    };
  })
  .handler(
    guardedProject("string.list", async ({ data, project }) => {
      const { slug, ...query } = data;
      return listStrings(platform.db, project, query);
    }),
  );

export const getStringFn = createServerFn({ method: "GET" })
  .validator((input: ProjectInput) => keyOf(input))
  .handler(
    guardedProject("string.list", async ({ data, project }) => {
      return getString(platform.db, project, data.keyId);
    }),
  );

export const getHistoryFn = createServerFn({ method: "GET" })
  .validator((input: ProjectInput) => tileOf(input))
  .handler(
    guardedProject("string.list", async ({ data, project }) => {
      return getHistory(platform.db, project, data);
    }),
  );

export const createKeyFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => {
    const body = fields(input);
    return {
      ...slugOf(input),
      name: text(body.name, "field.keyName", KEY_NAME_LENGTH).trim(),
      namespace: namespaceOf(body.namespace),
      ...sourceOf(body),
      tags: body.tags === undefined ? [] : tagList(body.tags),
    };
  })
  .handler(
    guardedProject("key.create", async ({ data, user, project }) => {
      const { slug, tags, ...key } = data;
      const created = await createKey(platform.db, project, key, user.id, new Date());
      await replaceKeyTags(platform.db, project, created.id, tags);
      await completeNewKeys(platform.db, project, [created.id], {
        actorId: user.id,
        now: new Date(),
      });
      return created;
    }),
  );

export const setKeyTagsFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => {
    const body = fields(input);
    return { ...keyOf(input), tags: tagList(body.tags) };
  })
  .handler(
    guardedProject("key.update", async ({ data, project }) => {
      const key = await getString(platform.db, project, data.keyId);
      await replaceKeyTags(platform.db, project, key.id, data.tags);
    }),
  );

export const listTagsFn = createServerFn({ method: "GET" })
  .validator((input: ProjectInput) => slugOf(input))
  .handler(
    guardedProject("string.list", async ({ project }) => {
      return listTags(platform.db, project);
    }),
  );

export const listNamespacesFn = createServerFn({ method: "GET" })
  .validator((input: ProjectInput) => slugOf(input))
  .handler(
    guardedProject("string.list", async ({ project }) => {
      return listNamespaces(platform.db, project);
    }),
  );

export const updateSourceFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => {
    const body = fields(input);
    return { ...keyOf(input), ...sourceOf(body) };
  })
  .handler(
    guardedProject("key.update", ({ data, user, project }) =>
      updateSource(platform.db, project, data, user.id, new Date()),
    ),
  );

export const deleteKeyFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => keyOf(input))
  .handler(
    guardedProject("key.delete", ({ data, project, user }) =>
      deleteKey(platform.db, project, data.keyId, user.id, new Date()),
    ),
  );

export const saveTranslationFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => {
    const body = fields(input);
    return { ...tileOf(input), text: plainText(body.text, "field.translation", TEXT_LENGTH) };
  })
  .handler(
    guardedProject("translation.save", async ({ data, user, project, access }) => {
      requireLanguage(access, data.lang);
      return saveTranslation(platform.db, project, data, user.id, new Date());
    }),
  );

export const approveTranslationFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => {
    const body = fields(input);
    return {
      ...tileOf(input),
      text:
        body.text === undefined
          ? undefined
          : plainText(body.text, "field.translation", TEXT_LENGTH),
    };
  })
  .handler(
    guardedProject("translation.approve", async ({ data, user, project, access }) => {
      return approveTranslation(
        platform.db,
        project,
        data,
        { allowed: mayTranslate(access, data.lang, "review") },
        user.id,
        new Date(),
      );
    }),
  );
