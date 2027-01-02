import { createServerFn } from "@tanstack/react-start";
import { KEYS_PER_REQUEST } from "@tessera/core/api";
import { isReview, KEY_ACTIONS, TILE_ACTIONS } from "@tessera/core/bulk";
import { CHECK_IDS } from "@tessera/core/qa/index";
import { TILE_STATUSES } from "@tessera/core/status";
import { AuthzError, allows, mayTranslate } from "../authz";
import { guardedProject } from "../guard";
import {
  cursorOf,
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
  type ProjectInput,
  tagFilter,
  tagList,
  text,
} from "../input";
import { platform } from "../platform";
import { purgeKeys } from "../repo/deletion";
import {
  changeKeys,
  changeTiles,
  listRecentOperations,
  type Selection,
  undoOperation,
} from "../repo/operations";
import { listTrash, restoreKeys } from "../repo/trash";

const statusOf = (value: unknown) =>
  value === undefined ? undefined : oneOf(value, TILE_STATUSES, "field.status");

function selectionOf(value: unknown): Selection {
  const given = fields(value);
  if (given.keyIds !== undefined) {
    return { keyIds: idList(given.keyIds, "field.keys", KEYS_PER_REQUEST) };
  }
  const filter = fields(given.filter);
  return {
    filter: {
      status: statusOf(filter.status),
      languages:
        filter.languages === undefined
          ? undefined
          : languageList(filter.languages, "field.languages"),
      search: optionalText(filter.search, "field.search", 200) ?? undefined,
      tags: tagFilter(filter.tags),
      namespace: optionalNamespace(filter.namespace),
      comments:
        filter.comments === undefined
          ? undefined
          : oneOf(filter.comments, ["open"], "field.comment"),
    },
    cursor: cursorOf(given.cursor),
  };
}

const requestOf = (body: Record<string, unknown>) => ({
  slug: text(body.slug, "field.project", 60),
  operationId: newId(body.operationId, "field.operation"),
  selection: selectionOf(body.selection),
  dryRun: flag(body.dryRun, "field.dryRun"),
});

export const changeTilesFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => {
    const body = fields(input);
    return {
      ...requestOf(body),
      action: oneOf(body.action, TILE_ACTIONS, "field.action"),
      languages: languageList(body.languages, "field.languages"),
      status: statusOf(body.status),
      checks:
        body.checks === undefined
          ? undefined
          : idList(body.checks, "field.checks", CHECK_IDS.length).map((check) =>
              oneOf(check, CHECK_IDS, "field.check"),
            ),
    };
  })
  .handler(
    guardedProject("translation.bulk", async ({ data, user, project, access }) => {
      const needed = isReview(data.action) ? "review" : "translate";
      if (!allows(access, needed)) {
        throw new AuthzError(403, "refusal.onlyTranslate");
      }
      const languages = data.languages.filter((lang) => mayTranslate(access, lang));
      if (languages.length === 0) {
        throw new AuthzError(403, "refusal.notAssignedShown");
      }
      return changeTiles(
        platform.db,
        project,
        { ...data, languages },
        { id: data.operationId, actorId: user.id, now: new Date() },
      );
    }),
  );

export const changeKeysFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => {
    const body = fields(input);
    const action = oneOf(body.action, KEY_ACTIONS, "field.action");
    const namesTags = action === "tag" || action === "untag";
    const tags = namesTags ? tagList(body.tags) : [];
    if (namesTags && tags.length === 0) throw new InputError("input.noTag");
    const namespace = action === "move" ? namespaceOf(body.namespace) : undefined;
    return { ...requestOf(body), action, tags, namespace };
  })
  .handler(
    guardedProject("key.bulk", async ({ data, user, project }) => {
      return changeKeys(platform.db, project, data, {
        id: data.operationId,
        actorId: user.id,
        now: new Date(),
      });
    }),
  );

export const undoOperationFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => {
    const body = fields(input);
    return {
      slug: text(body.slug, "field.project", 60),
      operationId: text(body.operationId, "field.operation", 60),
    };
  })
  .handler(
    guardedProject("operation.undo", async ({ data, user, project, access }) => {
      return undoOperation(
        platform.db,
        project,
        data.operationId,
        {
          actorId: user.id,
          mayUndoOthers: allows(access, "edit"),
          mayTranslate: (lang) => mayTranslate(access, lang),
        },
        new Date(),
      );
    }),
  );

export const getActivityFn = createServerFn({ method: "GET" })
  .validator((input: ProjectInput) => ({ slug: text(fields(input).slug, "field.project", 60) }))
  .handler(
    guardedProject("operation.list", async ({ user, project, access }) => {
      const manages = allows(access, "edit");
      const [operations, trash] = await Promise.all([
        listRecentOperations(platform.db, project, new Date()),
        manages ? listTrash(platform.db, project) : null,
      ]);
      return {
        operations: operations.map(({ actorId, ...entry }) => ({
          ...entry,
          mayUndo: !entry.undone && (manages || actorId === user.id),
        })),
        trash,
      };
    }),
  );

export const purgeKeysFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => {
    const body = fields(input);
    return {
      slug: text(body.slug, "field.project", 60),
      keyIds: idList(body.keyIds, "field.keys", KEYS_PER_REQUEST),
    };
  })
  .handler(
    guardedProject("key.purge", async ({ data, project }) => {
      await purgeKeys(platform.db, project, data.keyIds);
    }),
  );

export const restoreKeysFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => {
    const body = fields(input);
    return {
      slug: text(body.slug, "field.project", 60),
      keyIds: idList(body.keyIds, "field.keys", KEYS_PER_REQUEST),
    };
  })
  .handler(
    guardedProject("key.restore", async ({ data, project, user }) => {
      await restoreKeys(platform.db, project, data.keyIds, user.id, new Date());
    }),
  );
