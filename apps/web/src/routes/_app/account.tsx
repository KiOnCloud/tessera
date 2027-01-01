import { createFileRoute, getRouteApi, useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import { DeleteSection } from "~/components/ui/delete-section";
import { Field, FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { deleteAccountFn, getAccountEndFn, renameAccountFn } from "~/server/functions/account";
import type { AccountEnd } from "~/server/repo/deletion";

const appRoute = getRouteApi("/_app");

export const Route = createFileRoute("/_app/account")({
  loader: () => getAccountEndFn(),
  component: AccountPage,
});

function whatGoes({ alone }: AccountEnd): string {
  const base =
    "You are signed out everywhere and removed from every workspace. Translations you wrote stay, without your name.";
  return alone.length === 0
    ? base
    : `${base} You are the only member of ${alone.join(", ")}, so that is deleted with all its projects.`;
}

function AccountPage() {
  const { app } = appRoute.useRouteContext();
  const end = Route.useLoaderData();
  const router = useRouter();
  const navigate = useNavigate();
  const [saved, setSaved] = useState(false);
  const rename = useSubmit(async (form: HTMLFormElement) => {
    setSaved(false);
    await renameAccountFn({ data: { name: String(new FormData(form).get("name")) } });
    await router.invalidate();
    setSaved(true);
  });

  return (
    <main className="page">
      <div className="page-heading">
        <h1>Your account</h1>
      </div>
      <section className="card" aria-labelledby="profile-heading">
        <h2 id="profile-heading">Profile</h2>
        <form
          method="post"
          className="inline-form"
          onSubmit={(event) => {
            event.preventDefault();
            void rename.run(event.currentTarget);
          }}
        >
          <Field
            key={app.user.name}
            label="Your name"
            name="name"
            autoComplete="name"
            required
            maxLength={80}
            defaultValue={app.user.name}
          />
          <Button type="submit" disabled={rename.pending}>
            {rename.pending ? "Saving…" : "Save name"}
          </Button>
        </form>
        <p role="status" className="field-hint">
          {saved ? "Saved." : ""}
        </p>
        <FormError message={rename.error} />
        <dl className="facts">
          <dt>Email</dt>
          <dd>{app.user.email}</dd>
        </dl>
      </section>

      {end.needOwner.length === 0 ? (
        <DeleteSection
          title="Delete account"
          explanation={whatGoes(end)}
          proof={{ label: "Password", type: "password" }}
          onDelete={async (password) => {
            await deleteAccountFn({ data: { password } });
            await navigate({ to: "/sign-in" });
          }}
        />
      ) : (
        <section className="card card-danger" aria-label="Delete account">
          <h2>Delete account</h2>
          <p className="muted">
            You are the only owner of {end.needOwner.join(", ")}. Make another member an owner, or
            delete the workspace, before you delete your account.
          </p>
        </section>
      )}
    </main>
  );
}
