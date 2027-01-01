import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { languageName } from "~/components/strings/language-name";
import { Button } from "~/components/ui/button";
import { FormError, TextAreaField } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import {
  ABOUT_LENGTH,
  LANGUAGE_NOTE_LENGTH,
  saveProjectContextFn,
} from "~/server/functions/memory";
import type { Project, ProjectContext } from "~/server/repo/projects";

type AiContextSectionProps = { project: Project; context: ProjectContext };

export function AiContextSection({ project, context }: AiContextSectionProps) {
  const t = useText();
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
      <h2 id="ai-context-heading">{t("settings.context.heading")}</h2>
      <form
        method="post"
        className="stack-form"
        onSubmit={(event) => {
          event.preventDefault();
          void save.run(event.currentTarget);
        }}
      >
        <TextAreaField
          label={t("settings.context.about")}
          name="about"
          rows={3}
          maxLength={ABOUT_LENGTH}
          defaultValue={context.about ?? ""}
          placeholder={t("settings.context.aboutExample")}
          hint={t("settings.context.aboutHint")}
        />
        {project.languages.map((lang) => (
          <TextAreaField
            key={lang}
            label={t("settings.context.noteFor", { language: languageName(lang) })}
            name={`note:${lang}`}
            rows={2}
            maxLength={LANGUAGE_NOTE_LENGTH}
            defaultValue={context.notes[lang] ?? ""}
            hint={t("settings.context.noteHint", { lang })}
          />
        ))}
        <div className="form-actions">
          <Button type="submit" disabled={save.pending}>
            {save.pending ? t("common.saving") : t("settings.context.save")}
          </Button>
          <span role="status" className="muted">
            {saved ? t("settings.context.saved") : ""}
          </span>
        </div>
      </form>
      <FormError message={save.error} />
    </section>
  );
}
