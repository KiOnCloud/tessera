import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { OtherWays } from "~/components/account/other-ways";
import { AuthCard } from "~/components/app/auth-card";
import { Button } from "~/components/ui/button";
import { Field, FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import { getSignInOptions, signUp } from "~/server/functions/account";

export const Route = createFileRoute("/sign-up")({
  loader: () => getSignInOptions(),
  component: SignUpPage,
});

function SignUpPage() {
  const t = useText();
  const navigate = useNavigate();
  const options = Route.useLoaderData();
  const { run, pending, error } = useSubmit(async (form: FormData) => {
    await signUp({
      data: {
        name: String(form.get("name")),
        email: String(form.get("email")),
        password: String(form.get("password")),
      },
    });
    await navigate({ to: "/" });
  });

  return (
    <AuthCard title={t("account.createTitle")}>
      {options.openSignUp ? null : <p className="auth-note">{t("account.signUpByInvitation")}</p>}
      <form
        method="post"
        onSubmit={(event) => {
          event.preventDefault();
          void run(new FormData(event.currentTarget));
        }}
      >
        <Field label={t("common.name")} name="name" autoComplete="name" required maxLength={80} />
        <Field label={t("common.email")} name="email" type="email" autoComplete="email" required />
        <Field
          label={t("common.password")}
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={10}
          hint={t("common.passwordHint")}
        />
        <FormError message={error} />
        <Button type="submit" variant="primary" className="btn-large" disabled={pending}>
          {pending ? t("common.creating") : t("account.create")}
        </Button>
      </form>
      <OtherWays options={options} next="/" asksName />
      <p className="auth-links">
        <Link to="/sign-in">{t("account.haveAccount")}</Link>
      </p>
    </AuthCard>
  );
}
