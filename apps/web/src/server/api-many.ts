import {
  type ApiBulk,
  type ApiBulkRequest,
  type ApiKeyFilter,
  type ApiKeyIds,
  type ApiOperations,
  type ApiPurged,
  type ApiRestored,
  type ApiTrash,
  type ApiUndone,
  KEYS_PER_REQUEST,
  SEARCH_LENGTH,
} from "@tessera/core/api";
import { isReview, KEY_ACTIONS, TILE_ACTIONS } from "@tessera/core/bulk";
import { CHECK_IDS } from "@tessera/core/qa/index";
import { TILE_STATUSES } from "@tessera/core/status";
import { untranslated } from "~/i18n/text";
import type { Doer } from "./api-keys";
import { readCursor, writeCursor } from "./api-query";
import { type Access, AuthzError, allows, mayTranslate, permissionRefused } from "./authz";
import {
  fields,
  flag,
  InputError,
  idList,
  languageList,
  namespaceOf,
  newId,
  oneOf,
  optionalNamespace,
  optionalText,
  tagFilter,
  tagList,
} from "./input";
import type { Db } from "./platform";
import { purgeKeys } from "./repo/deletion";
import {
  changeKeys,
  changeTiles,
  listRecentOperations,
  type Selection,
  undoOperation,
} from "./repo/operations";
import type { Project } from "./repo/projects";
import { listTrash, restoreKeys } from "./repo/trash";

type Given<Body> = Partial<Record<keyof Body, unknown>>;

const statusOf = (value: unknown) =>
  value === undefined ? undefined : oneOf(value, TILE_STATUSES, "field.status");
const languagesOf = (value: unknown) =>
  value === undefined ? undefined : languageList(value, "field.languages");
const commentsOf = (value: unknown) =>
  value === undefined ? undefined : oneOf(value, ["open"], "field.comment");

function selectionOf(given: Given<ApiBulkRequest>): Selection {
  if ((given.keyIds === undefined) === (given.filter === undefined)) {
    throw new InputError(untranslated("Say which keys to change with either keyIds or filter."));
  }
  if (given.keyIds !== undefined) {
    return { keyIds: idList(given.keyIds, "field.keys", KEYS_PER_REQUEST) };
  }
  const filter: Given<ApiKeyFilter> = fields(given.filter);
  return {
    filter: {
      status: statusOf(filter.status),
      languages: languagesOf(filter.languages),
      search: optionalText(filter.search, "field.search", SEARCH_LENGTH) ?? undefined,
      tags: tagFilter(filter.tags),
      namespace: optionalNamespace(filter.namespace),
      comments: commentsOf(filter.comments),
    },
    cursor: readCursor(optionalText(given.cursor, "field.cursor", 500)),
  };
}

export const changesKeys = (body: unknown): boolean =>
  KEY_ACTIONS.some((action) => action === fields(body).action);

const requireKeyChange = (access: Access) => {
  if (!allows(access, "edit")) throw permissionRefused(access, "edit");
};

export async function changeMany(
  db: Db,
  target: Project,
  body: unknown,
  by: Doer,
): Promise<ApiBulk> {
  const given: Given<ApiBulkRequest> = fields(body);
  const action = oneOf(given.action, [...TILE_ACTIONS, ...KEY_ACTIONS], "field.action");
  const selection = selectionOf(given);
  const dryRun = given.dryRun === undefined ? false : flag(given.dryRun, "field.dryRun");
  const ref = {
    ...by,
    id:
      given.operation === undefined
        ? crypto.randomUUID()
        : newId(given.operation, "field.operation"),
  };
  const run = () => {
    if (action === "tag" || action === "untag" || action === "move" || action === "delete") {
      const tags = action === "tag" || action === "untag" ? tagList(given.tags ?? []) : [];
      if ((action === "tag" || action === "untag") && tags.length === 0) {
        throw new InputError("input.noTag");
      }
      const namespace = action === "move" ? namespaceOf(given.namespace) : undefined;
      return changeKeys(db, target, { action, selection, tags, namespace, dryRun }, ref);
    }
    const checks =
      given.checks === undefined
        ? undefined
        : idList(given.checks, "field.checks", CHECK_IDS.length).map((check) =>
            oneOf(check, CHECK_IDS, "field.check"),
          );
    const asked = languagesOf(given.languages) ?? target.languages;
    if (isReview(action) && !allows(by.access, "review")) {
      throw new AuthzError(403, "refusal.onlyTranslate");
    }
    const languages = asked.filter((lang) => mayTranslate(by.access, lang));
    if (asked.length > 0 && languages.length === 0) {
      throw new AuthzError(403, "refusal.notAssignedShown");
    }
    const status = statusOf(given.status);
    return changeTiles(db, target, { action, selection, languages, status, checks, dryRun }, ref);
  };
  if (changesKeys(body)) requireKeyChange(by.access);
  const { changed, skipped, nextCursor } = await run();
  return { operation: ref.id, dryRun, changed, skipped, nextCursor: writeCursor(nextCursor) };
}

export async function readOperations(db: Db, target: Project, now: Date): Promise<ApiOperations> {
  const operations = await listRecentOperations(db, target, now);
  return {
    operations: operations.map(({ id, action, at, undone, items }) => ({
      id,
      action,
      createdAt: at.toISOString(),
      undone,
      items,
    })),
  };
}

export const undoChange = (
  db: Db,
  target: Project,
  operationId: string,
  by: Doer,
): Promise<ApiUndone> =>
  undoOperation(
    db,
    target,
    operationId,
    {
      actorId: by.actorId,
      mayUndoOthers: allows(by.access, "edit"),
      mayTranslate: (lang) => mayTranslate(by.access, lang),
    },
    by.now,
  );

export async function readTrash(db: Db, target: Project): Promise<ApiTrash> {
  const { total, keys } = await listTrash(db, target);
  return {
    total,
    keys: keys.map(({ name, deletedAt, ...key }) => ({
      id: key.id,
      key: name,
      namespace: key.namespace,
      sourceText: key.sourceText,
      deletedAt: (deletedAt ?? new Date(0)).toISOString(),
      translations: key.translations,
    })),
  };
}

const keyIdsOf = (body: unknown) => {
  const given: Given<ApiKeyIds> = fields(body);
  return idList(given.keyIds, "field.keys", KEYS_PER_REQUEST);
};

export const bringBack = async (
  db: Db,
  target: Project,
  body: unknown,
  by: Doer,
): Promise<ApiRestored> => ({
  restored: await restoreKeys(db, target, keyIdsOf(body), by.actorId, by.now),
});

export const deleteForGood = async (
  db: Db,
  target: Project,
  body: unknown,
): Promise<ApiPurged> => ({ purged: await purgeKeys(db, target, keyIdsOf(body)) });
