import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { AuthCard } from "~/components/app/auth-card";
import { Button } from "~/components/ui/button";
import { Field, FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { getSignInOptions, requestPasswordReset } from "~/server/functions/account";

export const Route = createFileRoute("/forgot-password")({
  loader: () => getSignInOptions(),
  component: ForgotPasswordPage,
});

function ForgotPasswordPage() {
  const { resetEmailAvailable } = Route.useLoaderData();
  const [sent, setSent] = useState(false);
  const { run, pending, error } = useSubmit(async (form: FormData) => {
    await requestPasswordReset({ data: { email: String(form.get("email")) } });
    setSent(true);
  });

  if (!resetEmailAvailable) {
    return (
      <AuthCard title="Reset your password">
        <p className="auth-note">
          This server is not set up to send email, so it cannot send a reset link. Ask the owner of
          your workspace or the person who runs this server for help.
        </p>
        <p className="auth-links">
          <Link to="/sign-in">Back to sign in</Link>
        </p>
      </AuthCard>
    );
  }
  if (sent) {
    return (
      <AuthCard title="Check your email">
        <p className="auth-note">
          If an account exists for that address, a reset link is on its way. The link works once and
          expires in one hour.
        </p>
        <p className="auth-links">
          <Link to="/sign-in">Back to sign in</Link>
        </p>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="Reset your password">
      <form
        method="post"
        onSubmit={(event) => {
          event.preventDefault();
          void run(new FormData(event.currentTarget));
        }}
      >
        <Field label="Email" name="email" type="email" autoComplete="email" required />
        <FormError message={error} />
        <Button type="submit" variant="primary" className="btn-large" disabled={pending}>
          {pending ? "Sending…" : "Send reset link"}
        </Button>
      </form>
      <p className="auth-links">
        <Link to="/sign-in">Back to sign in</Link>
      </p>
    </AuthCard>
  );
}
