import { createServerFn } from "@tanstack/react-start";
import { textIn } from "~/i18n/text";
import { draftCell } from "../ai/draft-cell";
import { describeUsage, FILL_RUN_LIMIT, usageMonth } from "../ai/usage";
import { mayTranslate, requireLanguage } from "../authz";
import { guarded, guardedProject } from "../guard";
import {
  fields,
  flag,
  language,
  languageList,
  newId,
  type ProjectInput,
  slugOf,
  text,
} from "../input";
import { localeOf } from "../locale";
import { platform } from "../platform";
import {
  mayAskOtherVendors,
  readAllowance,
  readModelUsage,
  readUsage,
  saveOtherVendorsAllowed,
} from "../repo/ai-usage";
import { countRejectedDrafts, queueDrafts } from "../repo/auto-draft";
import { saveAutoDraft } from "../repo/projects";
import { saveShowsScreensToAi } from "../repo/screenshots";
import { listMissingTiles } from "../repo/strings";

export const getAiStatusFn = createServerFn({ method: "GET" }).handler(
  guarded("ai.status", async ({ membership }) => {
    const month = usageMonth(new Date());
    const { workspaceId } = membership;
    const {
      db,
      env: { ai },
    } = platform;
    const [{ left }, used, models, allowed] = await Promise.all([
      readAllowance(db, workspaceId, month, ai.monthlyTileLimit, new Date()),
      readUsage(db, workspaceId, month),
      readModelUsage(db, workspaceId, month),
      mayAskOtherVendors(db, workspaceId),
    ]);
    const monthlyTileLimit = left === null ? null : used.tiles + left;
    return describeUsage({ ...ai, monthlyTileLimit }, month, used, { models, allowed });
  }),
);

export const allowVendorsFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({ allowed: flag(fields(input).allowed, "field.allowVendors") }))
  .handler(
    guarded("ai.allowVendors", ({ data: { allowed }, membership }) =>
      saveOtherVendorsAllowed(platform.db, membership.workspaceId, allowed),
    ),
  );

export const countRejectedDraftsFn = createServerFn({ method: "GET" })
  .validator(slugOf)
  .handler(
    guardedProject("translation.draft", async ({ project }) =>
      countRejectedDrafts(platform.db, project),
    ),
  );

export const saveAutoDraftFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => ({
    ...slugOf(input),
    autoDraft: flag(fields(input).autoDraft, "field.autoDraft"),
  }))
  .handler(
    guardedProject("project.updateAi", async ({ data: { autoDraft }, project }) => {
      await saveAutoDraft(platform.db, project, autoDraft);
      await queueDrafts(platform.db, { ...project, autoDraft }, new Date());
    }),
  );

export const saveShowsScreensToAiFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => ({
    ...slugOf(input),
    shows: flag(fields(input).shows, "field.showsScreensToAi"),
  }))
  .handler(
    guardedProject("project.updateAi", ({ data: { shows }, project }) =>
      saveShowsScreensToAi(platform.db, project, shows, new Date()),
    ),
  );

export const listMissingTilesFn = createServerFn({ method: "GET" })
  .validator((input: ProjectInput) => {
    const body = fields(input);
    return {
      slug: text(body.slug, "field.project", 60),
      languages: languageList(body.languages, "field.languages"),
    };
  })
  .handler(
    guardedProject("translation.draft", async ({ data, project, access }) => {
      return listMissingTiles(
        platform.db,
        project,
        data.languages.filter((lang) => mayTranslate(access, lang)),
        FILL_RUN_LIMIT,
      );
    }),
  );

export const draftTranslationFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => {
    const body = fields(input);
    return {
      slug: text(body.slug, "field.project", 60),
      keyId: text(body.keyId, "field.key", 60),
      lang: language(body.lang, "field.language"),
      operationId:
        body.operationId === undefined ? undefined : newId(body.operationId, "field.operation"),
    };
  })
  .handler(
    guardedProject("translation.draft", async ({ data, user, project, access, headers }) => {
      requireLanguage(access, data.lang);
      return draftCell(
        { db: platform.db, ai: platform.env.ai, t: textIn(localeOf(headers)) },
        project,
        { keyId: data.keyId, lang: data.lang },
        user,
        new Date(),
        data.operationId,
      );
    }),
  );
