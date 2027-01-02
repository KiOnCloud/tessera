import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { OtherWays } from "~/components/account/other-ways";
import { AiDataNote } from "~/components/app/ai-data-note";
import { AuthCard } from "~/components/app/auth-card";
import { Button } from "~/components/ui/button";
import { Field, FormError } from "~/components/ui/field";
import { RichText } from "~/components/ui/rich-text";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import { getInvite, signOut, signUp } from "~/server/functions/account";
import { acceptInviteFn } from "~/server/functions/workspaces";

export const Route = createFileRoute("/invite/$token")({
  loader: ({ params }) => getInvite({ data: { token: params.token } }),
  component: InvitePage,
});

function InvitePage() {
  const t = useText();
  const { token } = Route.useParams();
  const { invite, signedInEmail, aiDraft, otherCompanies, options } = Route.useLoaderData();
  const navigate = useNavigate();
  const router = useRouter();

  const accept = useSubmit(async () => {
    await acceptInviteFn({ data: { token } });
    await navigate({ to: "/" });
  });
  const register = useSubmit(async (form: FormData, email: string) => {
    await signUp({
      data: {
        name: String(form.get("name")),
        email,
        password: String(form.get("password")),
        inviteToken: token,
      },
    });
    await acceptInviteFn({ data: { token } });
    await navigate({ to: "/" });
  });
  const switchAccount = useSubmit(async () => {
    await signOut();
    await router.invalidate();
  });

  if (invite === null) {
    return (
      <AuthCard title={t("invite.notValid")}>
        <p className="auth-note">{t("invite.askNewLink")}</p>
      </AuthCard>
    );
  }
  if (invite.state === "expired" || invite.state === "canceled") {
    return (
      <AuthCard title={t("invite.noLongerOpen")}>
        <p className="auth-note">
          {t("invite.askAgain", { workspace: invite.workspaceName, email: invite.email })}
        </p>
      </AuthCard>
    );
  }

  const invited = {
    workspace: invite.workspaceName,
    role: { key: `roleName.${invite.role}` },
    email: invite.email,
  } as const;
  const strong = { strong: (text: string) => <strong>{text}</strong> };
  const summary = (
    <p className="auth-note">
      {invite.languages.length > 0 ? (
        <RichText
          id="invite.summaryWithLanguages"
          values={{ ...invited, languages: invite.languages.join(", ") }}
          parts={strong}
        />
      ) : (
        <RichText id="invite.summary" values={invited} parts={strong} />
      )}
    </p>
  );
  const aiNote = aiDraft ? (
    <>
      <p className="auth-note">{t("invite.aiNote")}</p>
      <AiDataNote className="auth-note" otherCompanies={otherCompanies} />
    </>
  ) : null;

  if (signedInEmail !== null && signedInEmail.toLowerCase() === invite.email.toLowerCase()) {
    return (
      <AuthCard title={t("invite.join", { workspace: invite.workspaceName })}>
        {summary}
        {aiNote}
        <FormError message={accept.error} />
        <Button
          variant="primary"
          className="btn-large"
          disabled={accept.pending}
          onClick={() => void accept.run()}
        >
          {invite.state === "accepted" ? t("invite.openWorkspace") : t("invite.accept")}
        </Button>
      </AuthCard>
    );
  }
  if (signedInEmail !== null) {
    return (
      <AuthCard title={t("invite.join", { workspace: invite.workspaceName })}>
        {summary}
        <p className="auth-note">{t("invite.signedInAs", { email: signedInEmail })}</p>
        <FormError message={switchAccount.error} />
        <Button disabled={switchAccount.pending} onClick={() => void switchAccount.run()}>
          {t("invite.signOutToUse")}
        </Button>
      </AuthCard>
    );
  }
  if (invite.state === "accepted") {
    return (
      <AuthCard title={t("invite.alreadyAccepted")}>
        <p className="auth-links">
          <Link to="/sign-in">{t("account.signIn")}</Link>
        </p>
      </AuthCard>
    );
  }

  return (
    <AuthCard title={t("invite.join", { workspace: invite.workspaceName })}>
      {summary}
      {aiNote}
      <form
        method="post"
        onSubmit={(event) => {
          event.preventDefault();
          void register.run(new FormData(event.currentTarget), invite.email);
        }}
      >
        <Field label={t("common.email")} name="email" type="email" value={invite.email} readOnly />
        <Field label={t("common.name")} name="name" autoComplete="name" required maxLength={80} />
        <Field
          label={t("common.password")}
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={10}
          hint={t("common.passwordHint")}
        />
        <FormError message={register.error} />
        <Button type="submit" variant="primary" className="btn-large" disabled={register.pending}>
          {register.pending ? t("invite.joining") : t("invite.register")}
        </Button>
      </form>
      <OtherWays options={options} next={`/invite/${token}`} email={invite.email} asksName />
      <p className="auth-links">
        <Link to="/sign-in" search={{ next: `/invite/${token}` }}>
          {t("account.haveAccount")}
        </Link>
      </p>
    </AuthCard>
  );
}
