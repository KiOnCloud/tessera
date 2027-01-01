import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { AuthCard } from "~/components/app/auth-card";
import { Button } from "~/components/ui/button";
import { Field, FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import { getSignInOptions, requestPasswordReset } from "~/server/functions/account";

export const Route = createFileRoute("/forgot-password")({
  loader: () => getSignInOptions(),
  component: ForgotPasswordPage,
});

function ForgotPasswordPage() {
  const t = useText();
  const { resetEmailAvailable } = Route.useLoaderData();
  const [sent, setSent] = useState(false);
  const { run, pending, error } = useSubmit(async (form: FormData) => {
    await requestPasswordReset({ data: { email: String(form.get("email")) } });
    setSent(true);
  });

  if (!resetEmailAvailable) {
    return (
      <AuthCard title={t("account.reset")}>
        <p className="auth-note">{t("account.noEmailNote")}</p>
        <p className="auth-links">
          <Link to="/sign-in">{t("account.back")}</Link>
        </p>
      </AuthCard>
    );
  }
  if (sent) {
    return (
      <AuthCard title={t("account.checkEmail")}>
        <p className="auth-note">{t("account.checkEmailNote")}</p>
        <p className="auth-links">
          <Link to="/sign-in">{t("account.back")}</Link>
        </p>
      </AuthCard>
    );
  }
  return (
    <AuthCard title={t("account.reset")}>
      <form
        method="post"
        onSubmit={(event) => {
          event.preventDefault();
          void run(new FormData(event.currentTarget));
        }}
      >
        <Field label={t("common.email")} name="email" type="email" autoComplete="email" required />
        <FormError message={error} />
        <Button type="submit" variant="primary" className="btn-large" disabled={pending}>
          {pending ? t("account.sending") : t("account.sendLink")}
        </Button>
      </form>
      <p className="auth-links">
        <Link to="/sign-in">{t("account.back")}</Link>
      </p>
    </AuthCard>
  );
}
