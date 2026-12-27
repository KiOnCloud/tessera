import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { Button } from "~/components/ui/button";
import { Field, FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { createWorkspaceFn } from "~/server/functions/workspaces";

export const Route = createFileRoute("/_app/workspaces/new")({
  component: NewWorkspacePage,
});

function NewWorkspacePage() {
  const navigate = useNavigate();
  const router = useRouter();
  const { run, pending, error } = useSubmit(async (form: FormData) => {
    await createWorkspaceFn({ data: { name: String(form.get("name")) } });
    await router.invalidate();
    await navigate({ to: "/" });
  });

  return (
    <main className="page page-narrow">
      <h1>New workspace</h1>
      <p className="page-lead">
        A workspace holds one company or team. Its projects and members are kept apart from every
        other workspace.
      </p>
      <form
        method="post"
        className="card"
        onSubmit={(event) => {
          event.preventDefault();
          void run(new FormData(event.currentTarget));
        }}
      >
        <Field label="Workspace name" name="name" required maxLength={80} />
        <FormError message={error} />
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? "Creating…" : "Create workspace"}
        </Button>
      </form>
    </main>
  );
}
