import { createServerFn } from "@tanstack/react-start";
import { CHECK_IDS, CHECK_SETTINGS, CONFIGURABLE_CHECKS } from "@tessera/core/qa/index";
import { allows, requireLanguage } from "../authz";
import { guardedProject } from "../guard";
import {
  cursorOf,
  fields,
  flag,
  language,
  languageList,
  oneOf,
  type ProjectInput,
  slugOf,
  text,
} from "../input";
import { platform } from "../platform";
import { ignoreFinding, listFindings, listIgnored, reportFindingAgain } from "../repo/checks";
import { saveCheckSettings } from "../repo/projects";

const DETAIL_LENGTH = 400;

export const listFindingsFn = createServerFn({ method: "GET" })
  .validator((input: ProjectInput) => {
    const body = fields(input);
    return {
      ...slugOf(input),
      languages: languageList(body.languages, "field.languages"),
      cursor: cursorOf(body.cursor),
    };
  })
  .handler(
    guardedProject("check.list", async ({ data, project }) => {
      return listFindings(platform.db, project, data);
    }),
  );

export const listIgnoredFn = createServerFn({ method: "GET" })
  .validator(slugOf)
  .handler(
    guardedProject("check.list", async ({ project }) => {
      return listIgnored(platform.db, project);
    }),
  );

export const ignoreFindingFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => {
    const body = fields(input);
    return {
      ...slugOf(input),
      keyId: text(body.keyId, "field.key", 60),
      lang: language(body.lang, "field.language"),
      check: oneOf(body.check, CHECK_IDS, "field.check"),
      detail: text(body.detail, "field.finding", DETAIL_LENGTH),
      ignored: flag(body.ignored, "field.ignored"),
    };
  })
  .handler(
    guardedProject("check.ignore", async ({ data, user, project, access }) => {
      requireLanguage(access, data.lang);
      const { slug, ignored, ...at } = data;
      if (!ignored) {
        await reportFindingAgain(platform.db, project, at);
        return;
      }
      await ignoreFinding(platform.db, project, at, {
        actorId: user.id,
        mayIgnoreErrors: allows(access, "edit"),
        now: new Date(),
      });
    }),
  );

export const saveCheckSettingsFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => {
    const body = fields(input);
    return {
      ...slugOf(input),
      lang: body.lang === null ? null : language(body.lang, "field.language"),
      checks: Object.fromEntries(
        Object.entries(fields(body.checks)).map(([check, setting]) => [
          oneOf(check, CONFIGURABLE_CHECKS, "field.check"),
          oneOf(setting, CHECK_SETTINGS, "field.level"),
        ]),
      ),
    };
  })
  .handler(
    guardedProject("check.update", async ({ data, project }) => {
      const { slug, ...settings } = data;
      await saveCheckSettings(platform.db, project, settings);
    }),
  );
