import { Button } from "~/components/ui/button";
import { SelectField } from "~/components/ui/field";
import type { Project } from "~/server/repo/projects";

type ExportOptionsProps = { project: Project; namespaces: readonly string[] };

export function ExportOptions({ project, namespaces }: ExportOptionsProps) {
  const languages = [
    { value: "all", label: "All languages, as a zip" },
    { value: project.sourceLang, label: `${project.sourceLang} (source)` },
    ...project.languages.map((lang) => ({ value: lang, label: lang })),
  ];

  return (
    <section className="card" aria-labelledby="export-heading">
      <h2 id="export-heading">Export</h2>
      <p className="muted">
        Files are written in the layout of the last source file you imported, so a diff in your
        repository shows only the strings that changed.
      </p>
      <form method="get" action={`/api/p/${project.slug}/export`}>
        <SelectField label="Language" name="lang" defaultValue="all" options={languages} />
        {namespaces.length > 1 ? (
          <SelectField
            label="Namespace"
            name="namespace"
            defaultValue=""
            options={[
              { value: "", label: "Every namespace, as a zip" },
              ...namespaces.map((namespace) => ({ value: namespace, label: namespace })),
            ]}
          />
        ) : null}
        <label className="check">
          <input type="checkbox" className="check-box" name="approved" value="1" />
          Only approved translations
        </label>
        <fieldset className="choices">
          <legend>A key without a translation</legend>
          <label className="check">
            <input type="radio" className="check-box" name="missing" value="empty" defaultChecked />
            Stays in the file with an empty text
          </label>
          <label className="check">
            <input type="radio" className="check-box" name="missing" value="omit" />
            Is left out of the file
          </label>
        </fieldset>
        <Button type="submit" variant="primary">
          Export
        </Button>
      </form>
    </section>
  );
}
