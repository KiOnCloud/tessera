import { createFileRoute, getRouteApi, useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { ConnectionsSection } from "~/components/account/connections-section";
import { HearingSection } from "~/components/account/hearing-section";
import { PlansLeftBehind } from "~/components/account/plans-left-behind";
import { readErrorParam } from "~/components/account/provider-error";
import { WaysIn } from "~/components/account/ways-in";
import { Button } from "~/components/ui/button";
import { DeleteSection } from "~/components/ui/delete-section";
import { Field, FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import type { Translate } from "~/i18n/text";
import {
  deleteAccountFn,
  getAccountEndFn,
  getWaysInFn,
  renameAccountFn,
} from "~/server/functions/account";
import { listConnectionsFn } from "~/server/functions/connections";
import { getHearingFn } from "~/server/functions/notifications";
import { listPlansLeftBehindFn } from "~/server/functions/plan";
import type { AccountEnd } from "~/server/repo/deletion";

const appRoute = getRouteApi("/_app");

export const Route = createFileRoute("/_app/account")({
  validateSearch: readErrorParam,
  loader: async () => {
    const [end, ways, hearing, connections, plans] = await Promise.all([
      getAccountEndFn(),
      getWaysInFn(),
      getHearingFn(),
      listConnectionsFn(),
      listPlansLeftBehindFn(),
    ]);
    return { end, ways, hearing, connections, plans };
  },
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
  const { end, ways, hearing, connections, plans } = Route.useLoaderData();
  const { error: problem } = Route.useSearch();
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

      <WaysIn ways={ways} email={app.user.email} problem={problem} />

      <HearingSection hearing={hearing} projects={app.projects} />

      <ConnectionsSection connections={connections} />

      <PlansLeftBehind plans={plans} />

      {end.needOwner.length === 0 ? (
        <DeleteSection
          title={t("profile.delete.title")}
          explanation={whatGoes(t, end)}
          proof={
            ways.password
              ? { label: t("common.password"), type: "password" }
              : { label: t("profile.delete.typeEmail", { email: app.user.email }) }
          }
          onDelete={async (proof) => {
            await deleteAccountFn({ data: { proof } });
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
