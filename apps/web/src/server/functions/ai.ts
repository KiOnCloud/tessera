import { createServerFn } from "@tanstack/react-start";
import { draftCell } from "../ai/draft-cell";
import { describeUsage, FILL_RUN_LIMIT, usageMonth } from "../ai/usage";
import { mayTranslate, requireLanguage } from "../authz";
import { guarded, guardedProject } from "../guard";
import { fields, language, languageList, newId, type ProjectInput, text } from "../input";
import { platform } from "../platform";
import { readUsage } from "../repo/ai-usage";
import { listMissingTiles } from "../repo/strings";

export const getAiStatusFn = createServerFn({ method: "GET" }).handler(
  guarded("ai.status", async ({ membership }) => {
    const month = usageMonth(new Date());
    return describeUsage(
      platform.env.ai,
      month,
      await readUsage(platform.db, membership.workspaceId, month),
    );
  }),
);

export const listMissingTilesFn = createServerFn({ method: "GET" })
  .validator((input: ProjectInput) => {
    const body = fields(input);
    return {
      slug: text(body.slug, "Project", 60),
      languages: languageList(body.languages, "Languages"),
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
      slug: text(body.slug, "Project", 60),
      keyId: text(body.keyId, "Key", 60),
      lang: language(body.lang, "Language"),
      operationId:
        body.operationId === undefined ? undefined : newId(body.operationId, "Operation"),
    };
  })
  .handler(
    guardedProject("translation.draft", async ({ data, user, project, access }) => {
      requireLanguage(access, data.lang);
      return draftCell(
        { db: platform.db, ai: platform.env.ai },
        project,
        { keyId: data.keyId, lang: data.lang },
        user,
        new Date(),
        data.operationId,
      );
    }),
  );
