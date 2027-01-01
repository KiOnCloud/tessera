import { createServerFn } from "@tanstack/react-start";
import { isReview, KEY_ACTIONS, TILE_ACTIONS } from "@tessera/core/bulk";
import { CHECK_IDS } from "@tessera/core/qa/index";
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
  KEYS_PER_REQUEST,
  listRecentOperations,
  type Selection,
  undoOperation,
} from "../repo/operations";
import { listTrash, restoreKeys } from "../repo/trash";

const STATUSES = ["missing", "review", "approved"] as const;

const statusOf = (value: unknown) =>
  value === undefined ? undefined : oneOf(value, STATUSES, "Status");

function selectionOf(value: unknown): Selection {
  const given = fields(value);
  if (given.keyIds !== undefined) {
    return { keyIds: idList(given.keyIds, "Keys", KEYS_PER_REQUEST) };
  }
  const filter = fields(given.filter);
  return {
    filter: {
      status: statusOf(filter.status),
      languages:
        filter.languages === undefined ? undefined : languageList(filter.languages, "Languages"),
      search: optionalText(filter.search, "Search", 200) ?? undefined,
      tags: tagFilter(filter.tags),
      namespace: optionalNamespace(filter.namespace),
    },
    cursor: cursorOf(given.cursor),
  };
}

const requestOf = (body: Record<string, unknown>) => ({
  slug: text(body.slug, "Project", 60),
  operationId: newId(body.operationId, "Operation"),
  selection: selectionOf(body.selection),
  dryRun: flag(body.dryRun, "Dry run"),
});

export const changeTilesFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => {
    const body = fields(input);
    return {
      ...requestOf(body),
      action: oneOf(body.action, TILE_ACTIONS, "Action"),
      languages: languageList(body.languages, "Languages"),
      status: statusOf(body.status),
      checks:
        body.checks === undefined
          ? undefined
          : idList(body.checks, "Checks", CHECK_IDS.length).map((check) =>
              oneOf(check, CHECK_IDS, "Check"),
            ),
    };
  })
  .handler(
    guardedProject("translation.bulk", async ({ data, user, project, access }) => {
      const needed = isReview(data.action) ? "review" : "translate";
      if (!allows(access, needed)) {
        throw new AuthzError(403, "You can translate in this project, but not approve.");
      }
      const languages = data.languages.filter((lang) => mayTranslate(access, lang));
      if (languages.length === 0) {
        throw new AuthzError(403, "You are not assigned to translate any language shown.");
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
    const action = oneOf(body.action, KEY_ACTIONS, "Action");
    const namesTags = action === "tag" || action === "untag";
    const tags = namesTags ? tagList(body.tags) : [];
    if (namesTags && tags.length === 0) throw new InputError("Name at least one tag.");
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
      slug: text(body.slug, "Project", 60),
      operationId: text(body.operationId, "Operation", 60),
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
  .validator((input: ProjectInput) => ({ slug: text(fields(input).slug, "Project", 60) }))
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
      slug: text(body.slug, "Project", 60),
      keyIds: idList(body.keyIds, "Keys", KEYS_PER_REQUEST),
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
      slug: text(body.slug, "Project", 60),
      keyIds: idList(body.keyIds, "Keys", KEYS_PER_REQUEST),
    };
  })
  .handler(
    guardedProject("key.restore", async ({ data, project }) => {
      await restoreKeys(platform.db, project, data.keyIds);
    }),
  );
