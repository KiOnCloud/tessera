import { createFileRoute, redirect, useNavigate, useRouter } from "@tanstack/react-router";
import { FILE_FORMAT_IDS } from "@tessera/core/formats/types";
import { splitLanguages } from "~/components/team/language-chips";
import { Button } from "~/components/ui/button";
import { Field, FormError, SelectField } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import { can } from "~/server/authz";
import { createProjectFn } from "~/server/functions/projects";

export const Route = createFileRoute("/_app/projects/new")({
  beforeLoad: ({ context }) => {
    if (context.app.active === null || !can(context.app.active.role, "project.create")) {
      throw redirect({ to: "/" });
    }
  },
  component: NewProjectPage,
});

function NewProjectPage() {
  const t = useText();
  const navigate = useNavigate();
  const router = useRouter();
  const { run, pending, error } = useSubmit(async (form: FormData) => {
    const { slug } = await createProjectFn({
      data: {
        name: String(form.get("name")),
        sourceLang: String(form.get("sourceLang")),
        fileFormat: String(form.get("fileFormat")),
        languages: splitLanguages(form.get("languages")),
      },
    });
    await router.invalidate();
    await navigate({ to: "/p/$slug/settings", params: { slug } });
  });

  return (
    <main className="page page-narrow">
      <h1>{t("projects.new")}</h1>
      <p className="page-lead">{t("projects.lead")}</p>
      <form
        method="post"
        className="card"
        onSubmit={(event) => {
          event.preventDefault();
          void run(new FormData(event.currentTarget));
        }}
      >
        <Field label={t("projects.name")} name="name" required maxLength={80} />
        <Field
          label={t("projects.sourceLanguage")}
          name="sourceLang"
          required
          defaultValue="en"
          hint={t("projects.sourceLanguageHint")}
        />
        <Field
          label={t("projects.targetLanguages")}
          name="languages"
          placeholder={t("projects.languagesExample")}
          hint={t("projects.targetLanguagesHint")}
        />
        <SelectField
          label={t("projects.fileFormat")}
          name="fileFormat"
          defaultValue="json-flat"
          options={FILE_FORMAT_IDS.map((id) => ({ value: id, label: t(`fileFormat.${id}`) }))}
        />
        <FormError message={error} />
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? t("common.creating") : t("projects.create")}
        </Button>
      </form>
    </main>
  );
}
