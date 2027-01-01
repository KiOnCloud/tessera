import { Button } from "~/components/ui/button";
import { SelectField } from "~/components/ui/field";
import { useText } from "~/hooks/use-text";
import type { Project } from "~/server/repo/projects";

type ExportOptionsProps = { project: Project; namespaces: readonly string[] };

export function ExportOptions({ project, namespaces }: ExportOptionsProps) {
  const t = useText();
  const languages = [
    { value: "all", label: t("files.exportAllLanguages") },
    { value: project.sourceLang, label: t("files.exportSource", { lang: project.sourceLang }) },
    ...project.languages.map((lang) => ({ value: lang, label: lang })),
  ];

  return (
    <section className="card" aria-labelledby="export-heading">
      <h2 id="export-heading">{t("files.export")}</h2>
      <p className="muted">{t("files.exportAbout")}</p>
      <form method="get" action={`/api/p/${project.slug}/export`}>
        <SelectField
          label={t("common.language")}
          name="lang"
          defaultValue="all"
          options={languages}
        />
        {namespaces.length > 1 ? (
          <SelectField
            label={t("namespace.label")}
            name="namespace"
            defaultValue=""
            options={[
              { value: "", label: t("files.exportAllNamespaces") },
              ...namespaces.map((namespace) => ({ value: namespace, label: namespace })),
            ]}
          />
        ) : null}
        <label className="check">
          <input type="checkbox" className="check-box" name="approved" value="1" />
          {t("files.exportOnlyApproved")}
        </label>
        <fieldset className="choices">
          <legend>{t("files.exportWithout")}</legend>
          <label className="check">
            <input type="radio" className="check-box" name="missing" value="empty" defaultChecked />
            {t("files.exportWithoutEmpty")}
          </label>
          <label className="check">
            <input type="radio" className="check-box" name="missing" value="omit" />
            {t("files.exportWithoutOmit")}
          </label>
        </fieldset>
        <Button type="submit" variant="primary">
          {t("files.export")}
        </Button>
      </form>
    </section>
  );
}
