import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { languageName } from "~/components/strings/language-name";
import { Button } from "~/components/ui/button";
import { FormError, TextAreaField } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import {
  ABOUT_LENGTH,
  LANGUAGE_NOTE_LENGTH,
  saveProjectContextFn,
} from "~/server/functions/memory";
import type { Project, ProjectContext } from "~/server/repo/projects";

type AiContextSectionProps = { project: Project; context: ProjectContext };

export function AiContextSection({ project, context }: AiContextSectionProps) {
  const router = useRouter();
  const [saved, setSaved] = useState(false);
  const save = useSubmit(async (form: HTMLFormElement) => {
    setSaved(false);
    const values = new FormData(form);
    await saveProjectContextFn({
      data: {
        slug: project.slug,
        about: String(values.get("about")),
        notes: Object.fromEntries(
          project.languages.map((lang) => [lang, String(values.get(`note:${lang}`))]),
        ),
      },
    });
    setSaved(true);
    await router.invalidate();
  });
  return (
    <section className="card" aria-labelledby="ai-context-heading">
      <h2 id="ai-context-heading">What AI should know</h2>
      <form
        method="post"
        className="stack-form"
        onSubmit={(event) => {
          event.preventDefault();
          void save.run(event.currentTarget);
        }}
      >
        <TextAreaField
          label="About this product"
          name="about"
          rows={3}
          maxLength={ABOUT_LENGTH}
          defaultValue={context.about ?? ""}
          placeholder="A food ordering app for office workers. Friendly and short."
          hint="What the product does, who uses it and how it speaks."
        />
        {project.languages.map((lang) => (
          <TextAreaField
            key={lang}
            label={`Note for ${languageName(lang)}`}
            name={`note:${lang}`}
            rows={2}
            maxLength={LANGUAGE_NOTE_LENGTH}
            defaultValue={context.notes[lang] ?? ""}
            hint={`Wording rules for ${lang}, such as how to address the reader.`}
          />
        ))}
        <div className="form-actions">
          <Button type="submit" disabled={save.pending}>
            {save.pending ? "Saving…" : "Save notes"}
          </Button>
          <span role="status" className="muted">
            {saved ? "Notes saved." : ""}
          </span>
        </div>
      </form>
      <FormError message={save.error} />
    </section>
  );
}
