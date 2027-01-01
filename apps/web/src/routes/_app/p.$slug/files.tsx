import { createFileRoute, getRouteApi, useRouter } from "@tanstack/react-router";
import { detectFormat } from "@tessera/core/formats/detect";
import {
  FILE_FORMAT_IDS,
  FILE_FORMAT_NAMES,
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

const formatOptions = FILE_FORMAT_IDS.map((id) => ({ value: id, label: FILE_FORMAT_NAMES[id] }));
const statusOptions = [
  { value: "review", label: "To review" },
  { value: "approved", label: "Approved" },
];

const counted = (count: number, one: string, many: string) =>
  `${count.toLocaleString("en")} ${count === 1 ? one : many}`;

function summaryOf(result: ImportResult, filename: string): string {
  const parts =
    result.kind === "source"
      ? [
          counted(result.added, "key added", "keys added"),
          counted(result.changed, "source text changed", "source texts changed"),
          counted(result.deleted, "key deleted", "keys deleted"),
          counted(
            result.sentBackToReview,
            "approved translation sent back to review",
            "approved translations sent back to review",
          ),
          counted(result.filledFromMemory, "tile filled from memory", "tiles filled from memory"),
        ]
      : [
          counted(result.added, "translation added", "translations added"),
          counted(result.changed, "translation changed", "translations changed"),
          counted(result.heldForReview, "held for review", "held for review"),
        ];
  return `Imported ${filename}: ${parts.join(", ")}.`;
}

function FilesPage() {
  const { project, access } = projectRoute.useLoaderData();
  const { namespaces } = Route.useLoaderData();
  if (!allows(access, "edit")) {
    return (
      <section className="card" aria-labelledby="files-heading">
        <h2 id="files-heading">Files</h2>
        <p className="muted">Only an owner or a developer can import and export files.</p>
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
      throw new Error("This file is larger than 5 MB. Split it into smaller files.");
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
    setDone(summaryOf(result, upload.filename));
    await router.invalidate();
  });

  const languages = [
    { value: project.sourceLang, label: `${project.sourceLang} (source strings)` },
    ...project.languages.map((code) => ({ value: code, label: `${code} (translations)` })),
  ];
  const changing =
    <Value,>(set: (value: Value) => void) =>
    (value: Value) => {
      set(value);
      setPreview(null);
    };

  return (
    <section className="card" aria-labelledby="import-heading">
      <h2 id="import-heading">Import</h2>
      <p className="muted">Nothing changes until you have seen the preview and applied it.</p>
      <form
        method="post"
        onSubmit={(event) => {
          event.preventDefault();
          void look.run();
        }}
      >
        <Field
          label="File"
          type="file"
          accept=".json,.arb,application/json"
          hint="JSON or Flutter ARB, up to 5 MB."
          onChange={(event) => void choose.run(event.target.files?.[0])}
        />
        <SelectField
          label="Language of this file"
          name="lang"
          value={lang}
          options={languages}
          onChange={changing(setLang)}
        />
        <NamespaceField known={namespaces} onChange={changing(setNamespace)} />
        <SelectField
          label="File format"
          name="format"
          value={format}
          options={formatOptions}
          hint={upload === null ? undefined : "Read from the file. Change it if it is wrong."}
          onChange={changing((value: string) => {
            if (isFileFormatId(value)) setFormat(value);
          })}
        />
        {lang === project.sourceLang ? null : (
          <SelectField
            label="Import as"
            name="status"
            value={status}
            options={statusOptions}
            hint="An approved import still runs the checks; a translation that fails one stays To review."
            onChange={changing((value: string) =>
              setStatus(value === "approved" ? "approved" : "review"),
            )}
          />
        )}
        <FormError message={choose.error ?? look.error} />
        <Button type="submit" variant="primary" disabled={upload === null || look.pending}>
          {look.pending ? "Reading…" : "Preview import"}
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
