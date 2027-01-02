import type { Sample } from "@tessera/core/api";
import { FORMAT_IDS, isFileFormatId } from "@tessera/core/formats/types";
import type { FileLoss } from "@tessera/core/formats/write-languages";
import { useRef, useState } from "react";
import { Button } from "~/components/ui/button";
import { FormError, SelectField } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import { checkExportFn } from "~/server/functions/files";
import type { Project } from "~/server/repo/projects";
import { LossList } from "./loss-list";

type ExportOptionsProps = { project: Project; namespaces: readonly string[] };

export function ExportOptions({ project, namespaces }: ExportOptionsProps) {
  const t = useText();
  const form = useRef<HTMLFormElement>(null);
  const [format, setFormat] = useState<string>(project.fileFormat);
  const [losses, setLosses] = useState<Sample<FileLoss> | null>(null);
  const check = useSubmit(async () => {
    if (form.current === null) return;
    setLosses(null);
    const query = Object.fromEntries(
      [...new FormData(form.current)].map(([name, value]) => [name, String(value)]),
    );
    const notes = await checkExportFn({ data: { slug: project.slug, query } });
    if (notes.losses.total === 0) form.current.submit();
    else setLosses(notes.losses);
  });
  const languages = [
    { value: "all", label: t("files.exportAllLanguages") },
    { value: project.sourceLang, label: t("files.exportSource", { lang: project.sourceLang }) },
    ...project.languages.map((lang) => ({ value: lang, label: lang })),
  ];

  return (
    <section className="card" aria-labelledby="export-heading">
      <h2 id="export-heading">{t("files.export")}</h2>
      <p className="muted">{t("files.exportAbout")}</p>
      <form
        ref={form}
        method="get"
        action={`/api/p/${project.slug}/export`}
        onChange={() => setLosses(null)}
        onSubmit={(event) => {
          event.preventDefault();
          void check.run();
        }}
      >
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
        <SelectField
          label={t("projects.fileFormat")}
          name="format"
          value={format}
          options={FORMAT_IDS.map((id) => ({ value: id, label: t(`fileFormat.${id}`) }))}
          hint={isFileFormatId(format) ? undefined : t("files.exportCleanFile")}
          onChange={setFormat}
        />
        <label className="check">
          <input type="checkbox" className="check-box" name="approved" value="1" />
          {t("files.exportOnlyApproved")}
        </label>
        {isFileFormatId(format) ? (
          <fieldset className="choices">
            <legend>{t("files.exportWithout")}</legend>
            <label className="check">
              <input
                type="radio"
                className="check-box"
                name="missing"
                value="empty"
                defaultChecked
              />
              {t("files.exportWithoutEmpty")}
            </label>
            <label className="check">
              <input type="radio" className="check-box" name="missing" value="omit" />
              {t("files.exportWithoutOmit")}
            </label>
          </fieldset>
        ) : null}
        {losses === null ? null : (
          <LossList title={t("files.exportLosses", { count: losses.total })} losses={losses} />
        )}
        <FormError message={check.error} />
        {losses === null ? (
          <Button type="submit" variant="primary" disabled={check.pending}>
            {t("files.export")}
          </Button>
        ) : (
          <Button variant="primary" onClick={() => form.current?.submit()}>
            {t("files.exportAnyway")}
          </Button>
        )}
      </form>
    </section>
  );
}
