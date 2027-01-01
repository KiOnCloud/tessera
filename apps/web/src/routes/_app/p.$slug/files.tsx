import { createFileRoute, getRouteApi, useRouter } from "@tanstack/react-router";
import { detectFormat } from "@tessera/core/formats/detect";
import {
  FILE_FORMAT_IDS,
  type FileFormatId,
  isFileFormatId,
  MAX_FILE_BYTES,
} from "@tessera/core/formats/types";
import { DEFAULT_NAMESPACE } from "@tessera/core/namespaces";
import type { TranslationStatus } from "@tessera/core/status";
import { useState } from "react";
import { ExportOptions } from "~/components/files/export-options";
import { ImportPreview } from "~/components/files/import-preview";
import { Button } from "~/components/ui/button";
import { Field, FormError, SelectField } from "~/components/ui/field";
import { NamespaceField } from "~/components/ui/namespace-field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import type { Translate } from "~/i18n/text";
import { allows } from "~/server/authz";
import {
  applyImportFn,
  type ImportResult,
  type ImportPreview as Preview,
  previewImportFn,
} from "~/server/functions/files";
import { listNamespacesFn } from "~/server/functions/strings";
import type { Project } from "~/server/repo/projects";

const projectRoute = getRouteApi("/_app/p/$slug");

export const Route = createFileRoute("/_app/p/$slug/files")({
  loader: async ({ params }) => ({
    namespaces: (await listNamespacesFn({ data: { slug: params.slug } })).map(
      ({ namespace }) => namespace,
    ),
  }),
  component: FilesPage,
});

type Upload = { filename: string; text: string };

const STATUSES: readonly TranslationStatus[] = ["review", "approved"];

function summaryOf(t: Translate, result: ImportResult, filename: string): string {
  return result.kind === "source"
    ? t("files.importedSource", {
        filename,
        added: result.added,
        changed: result.changed,
        deleted: result.deleted,
        sentBack: result.sentBackToReview,
        filled: result.filledFromMemory,
      })
    : t("files.importedTranslations", {
        filename,
        added: result.added,
        changed: result.changed,
        held: result.heldForReview,
      });
}

function FilesPage() {
  const t = useText();
  const { project, access } = projectRoute.useLoaderData();
  const { namespaces } = Route.useLoaderData();
  if (!allows(access, "edit")) {
    return (
      <section className="card" aria-labelledby="files-heading">
        <h2 id="files-heading">{t("nav.files")}</h2>
        <p className="muted">{t("files.onlyManagers")}</p>
      </section>
    );
  }
  return (
    <>
      <ImportCard project={project} namespaces={namespaces} />
      <ExportOptions project={project} namespaces={namespaces} />
    </>
  );
}

function ImportCard({ project, namespaces }: { project: Project; namespaces: readonly string[] }) {
  const t = useText();
  const router = useRouter();
  const [upload, setUpload] = useState<Upload | null>(null);
  const [format, setFormat] = useState<FileFormatId>(project.fileFormat);
  const [lang, setLang] = useState(project.sourceLang);
  const [namespace, setNamespace] = useState(DEFAULT_NAMESPACE);
  const [status, setStatus] = useState<TranslationStatus>("review");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const requestFor = (file: Upload) => ({
    slug: project.slug,
    ...file,
    format,
    namespace,
    ...(lang === project.sourceLang
      ? { kind: "source" as const }
      : { kind: "translation" as const, lang, status }),
  });

  const choose = useSubmit(async (file: File | undefined) => {
    setPreview(null);
    setDone(null);
    setUpload(null);
    if (file === undefined) return;
    if (file.size > MAX_FILE_BYTES) {
      throw new Error(t("files.tooLarge"));
    }
    const text = await file.text();
    setUpload({ filename: file.name, text });
    setFormat(detectFormat(text, file.name) ?? project.fileFormat);
  });
  const look = useSubmit(async () => {
    if (upload === null) return;
    setDone(null);
    setPreview(await previewImportFn({ data: requestFor(upload) }));
  });
  const apply = useSubmit(async (deleteRemoved: boolean) => {
    if (upload === null) return;
    const result = await applyImportFn({ data: { ...requestFor(upload), deleteRemoved } });
    setPreview(null);
    setDone(summaryOf(t, result, upload.filename));
    await router.invalidate();
  });

  const languages = [
    {
      value: project.sourceLang,
      label: t("files.languageOptionSource", { lang: project.sourceLang }),
    },
    ...project.languages.map((code) => ({
      value: code,
      label: t("files.languageOptionTranslations", { lang: code }),
    })),
  ];
  const changing =
    <Value,>(set: (value: Value) => void) =>
    (value: Value) => {
      set(value);
      setPreview(null);
    };

  return (
    <section className="card" aria-labelledby="import-heading">
      <h2 id="import-heading">{t("files.import")}</h2>
      <p className="muted">{t("files.aboutImport")}</p>
      <form
        method="post"
        onSubmit={(event) => {
          event.preventDefault();
          void look.run();
        }}
      >
        <Field
          label={t("files.file")}
          type="file"
          accept=".json,.arb,application/json"
          hint={t("files.fileHint")}
          onChange={(event) => void choose.run(event.target.files?.[0])}
        />
        <SelectField
          label={t("files.languageOfFile")}
          name="lang"
          value={lang}
          options={languages}
          onChange={changing(setLang)}
        />
        <NamespaceField known={namespaces} onChange={changing(setNamespace)} />
        <SelectField
          label={t("projects.fileFormat")}
          name="format"
          value={format}
          options={FILE_FORMAT_IDS.map((id) => ({ value: id, label: t(`fileFormat.${id}`) }))}
          hint={upload === null ? undefined : t("files.detectedHint")}
          onChange={changing((value: string) => {
            if (isFileFormatId(value)) setFormat(value);
          })}
        />
        {lang === project.sourceLang ? null : (
          <SelectField
            label={t("files.importAs")}
            name="status"
            value={status}
            options={STATUSES.map((value) => ({ value, label: t(`status.${value}`) }))}
            hint={t("files.importAsHint")}
            onChange={changing((value: string) =>
              setStatus(value === "approved" ? "approved" : "review"),
            )}
          />
        )}
        <FormError message={choose.error ?? look.error} />
        <Button type="submit" variant="primary" disabled={upload === null || look.pending}>
          {look.pending ? t("files.reading") : t("files.previewImport")}
        </Button>
      </form>

      {preview === null ? null : (
        <ImportPreview
          key={`${preview.filename}-${preview.kind}`}
          preview={preview}
          pending={apply.pending}
          error={apply.error}
          onApply={(deleteRemoved) => void apply.run(deleteRemoved)}
          onCancel={() => setPreview(null)}
        />
      )}
      {done === null ? null : (
        <p className="form-status" role="status">
          {done}
        </p>
      )}
    </section>
  );
}
