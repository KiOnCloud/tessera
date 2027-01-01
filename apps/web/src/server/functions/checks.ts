import { createServerFn } from "@tanstack/react-start";
import { CHECK_IDS, CHECK_SETTINGS, CONFIGURABLE_CHECKS } from "@tessera/core/qa/index";
import { AuthzError, can, mayTranslate } from "../authz";
import { guarded } from "../guard";
import { cursorOf, fields, flag, language, languageList, oneOf, text } from "../input";
import { platform } from "../platform";
import { ignoreFinding, listFindings, listIgnored, reportFindingAgain } from "../repo/checks";
import { requireProject, saveCheckSettings } from "../repo/projects";

const DETAIL_LENGTH = 400;

const slugOf = (input: unknown) => ({ slug: text(fields(input).slug, "Project", 60) });

export const listFindingsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => {
    const body = fields(input);
    return {
      ...slugOf(body),
      languages: languageList(body.languages, "Languages"),
      cursor: cursorOf(body.cursor),
    };
  })
  .handler(
    guarded("check.list", async ({ data, membership }) => {
      const project = await requireProject(platform.db, membership.workspaceId, data.slug);
      return listFindings(platform.db, project, data);
    }),
  );

export const listIgnoredFn = createServerFn({ method: "GET" })
  .validator(slugOf)
  .handler(
    guarded("check.list", async ({ data, membership }) => {
      const project = await requireProject(platform.db, membership.workspaceId, data.slug);
      return listIgnored(platform.db, project);
    }),
  );

export const ignoreFindingFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const body = fields(input);
    return {
      ...slugOf(body),
      keyId: text(body.keyId, "Key", 60),
      lang: language(body.lang, "Language"),
      check: oneOf(body.check, CHECK_IDS, "Check"),
      detail: text(body.detail, "Finding", DETAIL_LENGTH),
      ignored: flag(body.ignored, "Ignored"),
    };
  })
  .handler(
    guarded("check.ignore", async ({ data, user, membership }) => {
      if (!mayTranslate(membership, data.lang)) {
        throw new AuthzError(403, `You are not assigned to translate ${data.lang}.`);
      }
      const { slug, ignored, ...at } = data;
      const project = await requireProject(platform.db, membership.workspaceId, slug);
      if (!ignored) {
        await reportFindingAgain(platform.db, project, at);
        return;
      }
      await ignoreFinding(platform.db, project, at, {
        actorId: user.id,
        mayIgnoreErrors: can(membership.role, "check.update"),
        now: new Date(),
      });
    }),
  );

export const saveCheckSettingsFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const body = fields(input);
    return {
      ...slugOf(body),
      lang: body.lang === null ? null : language(body.lang, "Language"),
      checks: Object.fromEntries(
        Object.entries(fields(body.checks)).map(([check, setting]) => [
          oneOf(check, CONFIGURABLE_CHECKS, "Check"),
          oneOf(setting, CHECK_SETTINGS, "Level"),
        ]),
      ),
    };
  })
  .handler(
    guarded("check.update", async ({ data, membership }) => {
      const { slug, ...settings } = data;
      const project = await requireProject(platform.db, membership.workspaceId, slug);
      await saveCheckSettings(platform.db, project, settings);
    }),
  );
