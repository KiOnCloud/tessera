import { CheckField, Field, SelectField } from "~/components/ui/field";
import { type Access, PERMISSIONS, type Permission, takesLanguages } from "~/server/authz";
import type { ProjectChoice } from "~/server/functions/team";
import type { ChosenProjects } from "~/server/repo/members";
import { splitLanguages } from "./language-chips";

const NONE = "none";

const WORDING: Record<Permission, string> = {
  view: "View",
  translate: "Translate",
  review: "Translate and review",
  edit: "Edit keys and files",
  manage: "Manage",
};

const OPTIONS = [
  { value: NONE, label: "No access" },
  ...PERMISSIONS.map((value) => ({ value, label: WORDING[value] })),
];

type ProjectAccessFieldsProps = {
  projects: readonly ProjectChoice[];
  value: ChosenProjects;
  onChange: (value: ChosenProjects) => void;
};

export function ProjectAccessFields({ projects, value, onChange }: ProjectAccessFieldsProps) {
  const change = (projectId: string, access: Access | null) => {
    const { [projectId]: _before, ...others } = value ?? {};
    onChange(access === null ? others : { ...others, [projectId]: access });
  };
  return (
    <fieldset className="project-access">
      <legend>Projects</legend>
      <CheckField
        label="Only chosen projects"
        hint="Without this, the role applies to every project, also to new ones."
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
                  options={OPTIONS}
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
                    label={`Languages for ${project.name}`}
                    name={`languages-${project.id}`}
                    defaultValue={access.languages?.join(", ") ?? ""}
                    placeholder={project.languages.join(", ")}
                    hint="Leave empty for every language."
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
