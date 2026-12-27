import { createFileRoute, redirect, useNavigate, useRouter } from "@tanstack/react-router";
import { FILE_FORMAT_IDS, FILE_FORMAT_NAMES } from "@tessera/core/formats/types";
import { splitLanguages } from "~/components/team/language-chips";
import { Button } from "~/components/ui/button";
import { Field, FormError, SelectField } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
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

const formatOptions = FILE_FORMAT_IDS.map((id) => ({ value: id, label: FILE_FORMAT_NAMES[id] }));

function NewProjectPage() {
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
      <h1>New project</h1>
      <p className="page-lead">
        A project is one software product: a source language, the languages it is translated into,
        and the file format its strings live in.
      </p>
      <form
        method="post"
        className="card"
        onSubmit={(event) => {
          event.preventDefault();
          void run(new FormData(event.currentTarget));
        }}
      >
        <Field label="Project name" name="name" required maxLength={80} />
        <Field
          label="Source language"
          name="sourceLang"
          required
          defaultValue="en"
          hint="The language your product is written in, as a code such as en or pt-BR."
        />
        <Field
          label="Target languages"
          name="languages"
          placeholder="vi, ja"
          hint="Codes separated by commas. You can add more later."
        />
        <SelectField
          label="File format"
          name="fileFormat"
          defaultValue="json-flat"
          options={formatOptions}
        />
        <FormError message={error} />
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? "Creating…" : "Create project"}
        </Button>
      </form>
    </main>
  );
}
