import { useRouter } from "@tanstack/react-router";
import type { ImportResult, ImportPreview as Preview } from "@tessera/core/api";
import { bodyOfFile } from "@tessera/core/formats/file-body";
import { FORMAT_IDS, type FormatId, isFormatId, MAX_FILE_BYTES } from "@tessera/core/formats/types";
import { DEFAULT_NAMESPACE } from "@tessera/core/namespaces";
import type { TranslationStatus } from "@tessera/core/status";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import { Field, FormError, SelectField } from "~/components/ui/field";
import { NamespaceField } from "~/components/ui/namespace-field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import type { Translate } from "~/i18n/text";
import { applyImportFn, previewImportFn } from "~/server/functions/files";
import type { Project } from "~/server/repo/projects";
import { ImportPreview } from "./import-preview";

const EVERY_LANGUAGE = "every-language";

const ACCEPTED =
  ".json,.arb,.yaml,.yml,.properties,.resx,.csv,.xlsx,.po,.pot,.xlf,.xliff,.xml,.strings,.stringsdict,.xcstrings";

type Upload = { filename: string; data: Uint8Array };
type Inspected = { format: FormatId; languages: string[]; holdsSeveral: boolean };

const sameLanguage = (a: string, b: string) =>
  a.replaceAll("_", "-").toLowerCase() === b.replaceAll("_", "-").toLowerCase();

async function inspect(
  upload: Upload,
  chosen: FormatId | null,
  usual: FormatId,
): Promise<Inspected> {
  const [{ detectFileFormat }, { fileAdapterFor }, { FormatError }] = await Promise.all([
    import("@tessera/core/formats/detect"),
    import("@tessera/core/formats/file-adapters"),
    import("@tessera/core/formats/types"),
  ]);
  const format = chosen ?? detectFileFormat(upload.data, upload.filename) ?? usual;
  const adapter = fileAdapterFor(format);
  try {
    const languages = adapter.languages(upload.data);
    return { format, languages, holdsSeveral: adapter.multilingual && languages.length > 1 };
  } catch (error) {
    if (error instanceof FormatError) return { format, languages: [], holdsSeveral: false };
    throw error;
  }
}

const STATUSES: readonly TranslationStatus[] = ["review", "approved"];

function summaryOf(t: Translate, result: ImportResult, filename: string): string {
  if (result.kind === "every-language") {
    const { translations } = result;
    const sum = (count: (each: (typeof translations)[number]) => number) =>
      translations.reduce((total, each) => total + count(each), 0);
    return [
      summaryOf(t, { kind: "source", ...result.source }, filename),
      t("files.importedEveryLanguage", {
        languages: translations.map(({ lang }) => lang).join(", "),
        added: sum((each) => each.added),
        changed: sum((each) => each.changed),
        held: sum((each) => each.heldForReview),
      }),
    ].join(" ");
  }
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

export function ImportCard({
  project,
  namespaces,
}: {
  project: Project;
  namespaces: readonly string[];
}) {
  const t = useText();
  const router = useRouter();
  const [upload, setUpload] = useState<Upload | null>(null);
  const [format, setFormat] = useState<FormatId>(project.fileFormat);
  const [holdsSeveral, setHoldsSeveral] = useState(false);
  const [lang, setLang] = useState(project.sourceLang);
  const [namespace, setNamespace] = useState(DEFAULT_NAMESPACE);
  const [status, setStatus] = useState<TranslationStatus>("review");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const kindOfImport = () => {
    if (lang === EVERY_LANGUAGE) return { kind: EVERY_LANGUAGE, status };
    return lang === project.sourceLang ? { kind: "source" } : { kind: "translation", lang, status };
  };
  const requestFor = ({ filename, data }: Upload) => ({
    slug: project.slug,
    filename,
    ...bodyOfFile(data),
    format,
    namespace,
    ...kindOfImport(),
  });
  const settle = (found: Inspected) => {
    setFormat(found.format);
    setHoldsSeveral(found.holdsSeveral);
    const [only] = found.languages;
    const named = [project.sourceLang, ...project.languages].find(
      (code) => only !== undefined && sameLanguage(code, only),
    );
    if (found.holdsSeveral) setLang(EVERY_LANGUAGE);
    else if (found.languages.length === 1 && named !== undefined) setLang(named);
    else if (lang === EVERY_LANGUAGE) setLang(project.sourceLang);
  };

  const choose = useSubmit(async (file: File | undefined) => {
    setPreview(null);
    setDone(null);
    setUpload(null);
    if (file === undefined) return;
    if (file.size > MAX_FILE_BYTES) {
      throw new Error(t("files.tooLarge"));
    }
    const chosen = { filename: file.name, data: new Uint8Array(await file.arrayBuffer()) };
    settle(await inspect(chosen, null, project.fileFormat));
    setUpload(chosen);
  });
  const correctFormat = useSubmit(async (value: string) => {
    if (!isFormatId(value)) return;
    setPreview(null);
    if (upload === null) setFormat(value);
    else settle(await inspect(upload, value, value));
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
    ...(holdsSeveral ? [{ value: EVERY_LANGUAGE, label: t("files.languageOptionEvery") }] : []),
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
          accept={ACCEPTED}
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
          options={FORMAT_IDS.map((id) => ({ value: id, label: t(`fileFormat.${id}`) }))}
          hint={upload === null ? undefined : t("files.detectedHint")}
          onChange={(value) => void correctFormat.run(value)}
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
        <FormError message={choose.error ?? correctFormat.error ?? look.error} />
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
