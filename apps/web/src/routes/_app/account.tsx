import { createFileRoute, getRouteApi, useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import { DeleteSection } from "~/components/ui/delete-section";
import { Field, FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import type { Translate } from "~/i18n/text";
import { deleteAccountFn, getAccountEndFn, renameAccountFn } from "~/server/functions/account";
import type { AccountEnd } from "~/server/repo/deletion";

const appRoute = getRouteApi("/_app");

export const Route = createFileRoute("/_app/account")({
  loader: () => getAccountEndFn(),
  component: AccountPage,
});

function whatGoes(t: Translate, { alone }: AccountEnd): string {
  const base = t("profile.delete.about");
  return alone.length === 0
    ? base
    : `${base} ${t("profile.delete.alone", { workspaces: alone.join(", ") })}`;
}

function AccountPage() {
  const t = useText();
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
        <h1>{t("profile.title")}</h1>
      </div>
      <section className="card" aria-labelledby="profile-heading">
        <h2 id="profile-heading">{t("profile.heading")}</h2>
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
            label={t("profile.name")}
            name="name"
            autoComplete="name"
            required
            maxLength={80}
            defaultValue={app.user.name}
          />
          <Button type="submit" disabled={rename.pending}>
            {rename.pending ? t("common.saving") : t("profile.saveName")}
          </Button>
        </form>
        <p role="status" className="field-hint">
          {saved ? t("profile.saved") : ""}
        </p>
        <FormError message={rename.error} />
        <dl className="facts">
          <dt>{t("common.email")}</dt>
          <dd>{app.user.email}</dd>
        </dl>
      </section>

      {end.needOwner.length === 0 ? (
        <DeleteSection
          title={t("profile.delete.title")}
          explanation={whatGoes(t, end)}
          proof={{ label: t("common.password"), type: "password" }}
          onDelete={async (password) => {
            await deleteAccountFn({ data: { password } });
            await navigate({ to: "/sign-in" });
          }}
        />
      ) : (
        <section className="card card-danger" aria-label={t("profile.delete.title")}>
          <h2>{t("profile.delete.title")}</h2>
          <p className="muted">
            {t("profile.delete.needOwner", { workspaces: end.needOwner.join(", ") })}
          </p>
        </section>
      )}
    </main>
  );
}
