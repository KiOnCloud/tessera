import { CheckField, Field, SelectField } from "~/components/ui/field";
import { useText } from "~/hooks/use-text";
import { type Access, PERMISSIONS, takesLanguages } from "~/server/authz";
import type { ProjectChoice } from "~/server/functions/team";
import type { ChosenProjects } from "~/server/repo/members";
import { splitLanguages } from "./language-chips";

const NONE = "none";

type ProjectAccessFieldsProps = {
  projects: readonly ProjectChoice[];
  value: ChosenProjects;
  onChange: (value: ChosenProjects) => void;
};

export function ProjectAccessFields({ projects, value, onChange }: ProjectAccessFieldsProps) {
  const t = useText();
  const options = [
    { value: NONE, label: t("team.access.none") },
    ...PERMISSIONS.map((value) => ({ value, label: t(`permission.${value}`) })),
  ];
  const change = (projectId: string, access: Access | null) => {
    const { [projectId]: _before, ...others } = value ?? {};
    onChange(access === null ? others : { ...others, [projectId]: access });
  };
  return (
    <fieldset className="project-access">
      <legend>{t("nav.projects")}</legend>
      <CheckField
        label={t("team.access.onlyChosen")}
        hint={t("team.access.onlyChosenHint")}
        checked={value !== null}
        onChange={(chosen) => onChange(chosen ? {} : null)}
      />
      {value === null
        ? null
        : projects.map((project) => {
            const access = value[project.id];
            return (
              <div key={project.id} className="project-access-row">
                <SelectField
                  label={project.name}
                  name={`permission-${project.id}`}
                  value={access?.permission ?? NONE}
                  options={options}
                  onChange={(picked) => {
                    const permission = PERMISSIONS.find((known) => known === picked);
                    change(
                      project.id,
                      permission === undefined
                        ? null
                        : { permission, languages: access?.languages ?? null },
                    );
                  }}
                />
                {access !== undefined && takesLanguages(access.permission) ? (
                  <Field
                    label={t("team.access.languagesFor", { project: project.name })}
                    name={`languages-${project.id}`}
                    defaultValue={access.languages?.join(", ") ?? ""}
                    placeholder={project.languages.join(", ")}
                    hint={t("team.access.languagesHint")}
                    onChange={(event) => {
                      const languages = splitLanguages(event.target.value);
                      change(project.id, {
                        permission: access.permission,
                        languages: languages.length === 0 ? null : languages,
                      });
                    }}
                  />
                ) : null}
              </div>
            );
          })}
    </fieldset>
  );
}
