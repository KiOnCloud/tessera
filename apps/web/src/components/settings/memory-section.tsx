import { useRouter } from "@tanstack/react-router";
import type { ApiMemoryImport } from "@tessera/core/api";
import { MAX_FILE_BYTES } from "@tessera/core/formats/types";
import { decodeTmx } from "@tessera/core/memory/tmx";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import { CheckField, Field, FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useFormats, useText } from "~/hooks/use-text";
import {
  forgetMemoryFileFn,
  importMemoryFn,
  saveMemorySettingsFn,
} from "~/server/functions/memory";
import type { MemoryFile } from "~/server/repo/memory";
import type { Project } from "~/server/repo/projects";
import { describeMemoryImport } from "./memory-wording";

type MemorySectionProps = { project: Project; files: readonly MemoryFile[] };

export function MemorySection({ project, files }: MemorySectionProps) {
  const t = useText();
  const { number, utcDay } = useFormats();
  const router = useRouter();
  const slug = project.slug;
  const [done, setDone] = useState<string | null>(null);

  const settings = useSubmit(async (next: { memoryFill: boolean; sharesMemory: boolean }) => {
    await saveMemorySettingsFn({ data: { slug, ...next } });
    await router.invalidate();
  });
  const upload = useSubmit(async (form: HTMLFormElement) => {
    setDone(null);
    const file = new FormData(form).get("tmx");
    if (!(file instanceof File) || file.size === 0)
      throw new Error(t("settings.memory.chooseFile"));
    if (file.size > 2 * MAX_FILE_BYTES) {
      throw new Error(t("settings.memory.tooLarge"));
    }
    const text = decodeTmx(new Uint8Array(await file.arrayBuffer()));
    const result: ApiMemoryImport = await importMemoryFn({
      data: { slug, filename: file.name, text },
    });
    form.reset();
    setDone(describeMemoryImport(t, file.name, result));
    await router.invalidate();
  });
  const forget = useSubmit(async (filename: string) => {
    setDone(null);
    await forgetMemoryFileFn({ data: { slug, filename } });
    await router.invalidate();
  });
  const choose = (change: Partial<{ memoryFill: boolean; sharesMemory: boolean }>) =>
    void settings.run({
      memoryFill: project.memoryFill,
      sharesMemory: project.sharesMemory,
      ...change,
    });

  return (
    <section className="card" aria-labelledby="memory-heading">
      <h2 id="memory-heading">{t("settings.memory.heading")}</h2>
      <p className="muted">{t("settings.memory.about")}</p>
      <CheckField
        label={t("settings.memory.fill")}
        hint={t("settings.memory.fillHint")}
        checked={project.memoryFill}
        disabled={settings.pending}
        onChange={(memoryFill) => choose({ memoryFill })}
      />
      <CheckField
        label={t("settings.memory.share")}
        hint={t("settings.memory.shareHint")}
        checked={project.sharesMemory}
        disabled={settings.pending}
        onChange={(sharesMemory) => choose({ sharesMemory })}
      />
      <FormError message={settings.error} />

      <h3>{t("settings.memory.files")}</h3>
      {files.length === 0 ? (
        <p className="muted">{t("settings.memory.noFiles")}</p>
      ) : (
        <table className="rows rows-stack">
          <thead>
            <tr>
              <th scope="col">{t("settings.memory.file")}</th>
              <th scope="col">{t("common.translations")}</th>
              <th scope="col">{t("settings.memory.imported")}</th>
              <th scope="col">{t("common.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {files.map((file) => (
              <tr key={file.name}>
                <th scope="row">{file.name}</th>
                <td data-label={t("common.translations")}>{number(file.entries)}</td>
                <td data-label={t("settings.memory.imported")}>{utcDay(file.importedAt)}</td>
                <td>
                  <Button
                    variant="danger"
                    className="btn-small"
                    aria-label={t("settings.memory.forgetNamed", { name: file.name })}
                    disabled={forget.pending}
                    onClick={() => void forget.run(file.name)}
                  >
                    {t("settings.memory.forget")}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <FormError message={forget.error} />
      <form
        method="post"
        className="inline-form"
        onSubmit={(event) => {
          event.preventDefault();
          void upload.run(event.currentTarget);
        }}
      >
        <Field
          label={t("settings.memory.tmxFile")}
          name="tmx"
          type="file"
          accept=".tmx,.xml"
          required
        />
        <Button type="submit" disabled={upload.pending}>
          {upload.pending ? t("common.importing") : t("settings.memory.import")}
        </Button>
        <a className="btn" href={`/api/p/${slug}/memory`} download>
          {t("settings.memory.export")}
        </a>
      </form>
      <p role="status" className="muted">
        {done}
      </p>
      <FormError message={upload.error} />
    </section>
  );
}
