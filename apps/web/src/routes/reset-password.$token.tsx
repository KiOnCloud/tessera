import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { AuthCard } from "~/components/app/auth-card";
import { Button } from "~/components/ui/button";
import { Field, FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import { resetPassword } from "~/server/functions/account";

export const Route = createFileRoute("/reset-password/$token")({
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const t = useText();
  const { token } = Route.useParams();
  const navigate = useNavigate();
  const { run, pending, error } = useSubmit(async (form: FormData) => {
    await resetPassword({ data: { token, newPassword: String(form.get("password")) } });
    await navigate({ to: "/sign-in" });
  });

  return (
    <AuthCard title={t("account.choosePassword")}>
      <form
        method="post"
        onSubmit={(event) => {
          event.preventDefault();
          void run(new FormData(event.currentTarget));
        }}
      >
        <Field
          label={t("account.newPassword")}
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={10}
          hint={t("common.passwordHint")}
        />
        <FormError message={error} />
        <Button type="submit" variant="primary" className="btn-large" disabled={pending}>
          {pending ? t("common.saving") : t("account.savePassword")}
        </Button>
      </form>
      <p className="auth-links">
        <Link to="/forgot-password">{t("account.requestLink")}</Link>
      </p>
    </AuthCard>
  );
}
