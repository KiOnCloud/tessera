import { useRouter } from "@tanstack/react-router";
import {
  type CheckSetting,
  CONFIGURABLE_CHECKS,
  type ConfigurableCheckId,
  DEFAULT_LEVELS,
} from "@tessera/core/qa/index";
import { useState } from "react";
import { languageName } from "~/components/strings/language-name";
import { FormError, SelectField } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import { saveCheckSettingsFn } from "~/server/functions/checks";
import type { Project } from "~/server/repo/projects";

const SETTINGS: readonly CheckSetting[] = ["error", "warn", "off"];
const INHERIT = "";
const WHOLE_PROJECT = "";

export function LevelSettings({ project }: { project: Project }) {
  const t = useText();
  const router = useRouter();
  const [lang, setLang] = useState(WHOLE_PROJECT);
  const chosen = lang === WHOLE_PROJECT ? project.checks : (project.languageChecks[lang] ?? {});
  const save = useSubmit(async (check: ConfigurableCheckId, setting: string) => {
    const { [check]: _replaced, ...others } = chosen;
    await saveCheckSettingsFn({
      data: {
        slug: project.slug,
        lang: lang === WHOLE_PROJECT ? null : lang,
        checks: setting === INHERIT ? others : { ...others, [check]: setting },
      },
    });
    await router.invalidate();
  });
  const inherited = (check: ConfigurableCheckId) => {
    const setting =
      lang === WHOLE_PROJECT
        ? DEFAULT_LEVELS[check]
        : (project.checks[check] ?? DEFAULT_LEVELS[check]);
    return t(lang === WHOLE_PROJECT ? "level.default" : "level.inherited", {
      level: { key: `level.${setting}` },
    });
  };
  return (
    <section className="card" aria-labelledby="levels-heading">
      <h2 id="levels-heading">{t("level.heading")}</h2>
      <p className="muted">{t("level.about")}</p>
      <SelectField
        label={t("level.appliesTo")}
        name="lang"
        value={lang}
        onChange={setLang}
        options={[
          { value: WHOLE_PROJECT, label: t("checks.everyLanguage") },
          ...project.languages.map((entry) => ({ value: entry, label: languageName(entry) })),
        ]}
      />
      <FormError message={save.error} />
      <table className="rows rows-stack">
        <thead>
          <tr>
            <th scope="col">{t("checks.check")}</th>
            <th scope="col">{t("level.label")}</th>
          </tr>
        </thead>
        <tbody>
          {CONFIGURABLE_CHECKS.map((check) => (
            <tr key={check}>
              <th scope="row">
                <span className="row-title">{t(`check.${check}.label`)}</span>
                <span className="muted">{t(`check.${check}.description`)}</span>
              </th>
              <td data-label={t("level.label")}>
                <select
                  className="level-select"
                  aria-label={t("level.of", { check: { key: `check.${check}.label` } })}
                  value={chosen[check] ?? INHERIT}
                  disabled={save.pending}
                  onChange={(event) => void save.run(check, event.target.value)}
                >
                  <option value={INHERIT}>{inherited(check)}</option>
                  {SETTINGS.map((setting) => (
                    <option key={setting} value={setting}>
                      {t(`level.${setting}`)}
                    </option>
                  ))}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
