import { useRouter } from "@tanstack/react-router";
import type { ApiMemoryImport } from "@tessera/core/api";
import { MAX_FILE_BYTES } from "@tessera/core/formats/types";
import { decodeTmx } from "@tessera/core/memory/tmx";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import { CheckField, Field, FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import {
  forgetMemoryFileFn,
  importMemoryFn,
  saveMemorySettingsFn,
} from "~/server/functions/memory";
import type { MemoryFile } from "~/server/repo/memory";
import type { Project } from "~/server/repo/projects";
import { describeMemoryImport } from "./memory-wording";

type MemorySectionProps = { project: Project; files: readonly MemoryFile[] };

const count = new Intl.NumberFormat("en");
const day = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });

export function MemorySection({ project, files }: MemorySectionProps) {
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
    if (!(file instanceof File) || file.size === 0) throw new Error("Choose a TMX file first.");
    if (file.size > 2 * MAX_FILE_BYTES) {
      throw new Error("This file is too large. Split it into smaller files.");
    }
    const text = decodeTmx(new Uint8Array(await file.arrayBuffer()));
    const result: ApiMemoryImport = await importMemoryFn({
      data: { slug, filename: file.name, text },
    });
    form.reset();
    setDone(describeMemoryImport(file.name, result));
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
      <h2 id="memory-heading">Translation memory</h2>
      <p className="muted">
        Every approved translation is remembered. The Editor suggests what was approved for similar
        texts, and the very same text does not have to be translated twice.
      </p>
      <CheckField
        label="Fill new keys from memory"
        hint="A new key whose text was approved before gets that translation, waiting for review. Different answers fill nothing."
        checked={project.memoryFill}
        disabled={settings.pending}
        onChange={(memoryFill) => choose({ memoryFill })}
      />
      <CheckField
        label="Share with other projects of this workspace"
        hint="Off by default. Two projects see each other's approved translations only when both share."
        checked={project.sharesMemory}
        disabled={settings.pending}
        onChange={(sharesMemory) => choose({ sharesMemory })}
      />
      <FormError message={settings.error} />

      <h3>Memory files</h3>
      {files.length === 0 ? (
        <p className="muted">No file imported yet.</p>
      ) : (
        <table className="rows rows-stack">
          <thead>
            <tr>
              <th scope="col">File</th>
              <th scope="col">Translations</th>
              <th scope="col">Imported</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {files.map((file) => (
              <tr key={file.name}>
                <th scope="row">{file.name}</th>
                <td data-label="Translations">{count.format(file.entries)}</td>
                <td data-label="Imported">{day.format(file.importedAt)}</td>
                <td>
                  <Button
                    variant="danger"
                    className="btn-small"
                    aria-label={`Forget ${file.name}`}
                    disabled={forget.pending}
                    onClick={() => void forget.run(file.name)}
                  >
                    Forget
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
        <Field label="TMX file" name="tmx" type="file" accept=".tmx,.xml" required />
        <Button type="submit" disabled={upload.pending}>
          {upload.pending ? "Importing…" : "Import memory"}
        </Button>
        <a className="btn" href={`/api/p/${slug}/memory`} download>
          Export memory
        </a>
      </form>
      <p role="status" className="muted">
        {done}
      </p>
      <FormError message={upload.error} />
    </section>
  );
}
