import { useRouter } from "@tanstack/react-router";
import {
  CHECK_DESCRIPTIONS,
  type CheckSetting,
  CONFIGURABLE_CHECKS,
  type ConfigurableCheckId,
  DEFAULT_LEVELS,
} from "@tessera/core/qa/index";
import { useState } from "react";
import { languageName } from "~/components/strings/language-name";
import { FormError, SelectField } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { saveCheckSettingsFn } from "~/server/functions/checks";
import type { Project } from "~/server/repo/projects";

const LEVEL_NAMES: Record<CheckSetting, string> = { error: "Error", warn: "Warning", off: "Off" };
const INHERIT = "";
const WHOLE_PROJECT = "";

export function LevelSettings({ project }: { project: Project }) {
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
    const level =
      LEVEL_NAMES[
        lang === WHOLE_PROJECT
          ? DEFAULT_LEVELS[check]
          : (project.checks[check] ?? DEFAULT_LEVELS[check])
      ];
    return lang === WHOLE_PROJECT ? `${level} (default)` : `${level} (as in the project)`;
  };
  return (
    <section className="card" aria-labelledby="levels-heading">
      <h2 id="levels-heading">What to check</h2>
      <p className="muted">
        An error blocks approval, a warning does not. Translations that are approved already stay
        approved. Placeholders and plural syntax are always errors, because a broken one can stop
        the product from working.
      </p>
      <SelectField
        label="Applies to"
        name="lang"
        value={lang}
        onChange={setLang}
        options={[
          { value: WHOLE_PROJECT, label: "Every language" },
          ...project.languages.map((entry) => ({ value: entry, label: languageName(entry) })),
        ]}
      />
      <FormError message={save.error} />
      <table className="rows rows-stack">
        <thead>
          <tr>
            <th scope="col">Check</th>
            <th scope="col">Level</th>
          </tr>
        </thead>
        <tbody>
          {CONFIGURABLE_CHECKS.map((check) => (
            <tr key={check}>
              <th scope="row">
                <span className="row-title">{CHECK_DESCRIPTIONS[check].label}</span>
                <span className="muted">{CHECK_DESCRIPTIONS[check].description}</span>
              </th>
              <td data-label="Level">
                <select
                  className="level-select"
                  aria-label={`Level of ${CHECK_DESCRIPTIONS[check].label}`}
                  value={chosen[check] ?? INHERIT}
                  disabled={save.pending}
                  onChange={(event) => void save.run(check, event.target.value)}
                >
                  <option value={INHERIT}>{inherited(check)}</option>
                  {Object.entries(LEVEL_NAMES).map(([setting, name]) => (
                    <option key={setting} value={setting}>
                      {name}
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
