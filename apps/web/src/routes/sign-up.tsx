import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { AuthCard } from "~/components/app/auth-card";
import { Button } from "~/components/ui/button";
import { Field, FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { getSignInOptions, signUp } from "~/server/functions/account";

export const Route = createFileRoute("/sign-up")({
  loader: () => getSignInOptions(),
  component: SignUpPage,
});

function SignUpPage() {
  const navigate = useNavigate();
  const { openSignUp } = Route.useLoaderData();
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
    <AuthCard title="Create an account">
      {openSignUp ? null : (
        <p className="auth-note">
          Sign-up is by invitation. If a workspace owner sent you a link, open that link instead.
        </p>
      )}
      <form
        method="post"
        onSubmit={(event) => {
          event.preventDefault();
          void run(new FormData(event.currentTarget));
        }}
      >
        <Field label="Name" name="name" autoComplete="name" required maxLength={80} />
        <Field label="Email" name="email" type="email" autoComplete="email" required />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={10}
          hint="At least 10 characters."
        />
        <FormError message={error} />
        <Button type="submit" variant="primary" className="btn-large" disabled={pending}>
          {pending ? "Creating…" : "Create account"}
        </Button>
      </form>
      <p className="auth-links">
        <Link to="/sign-in">I already have an account</Link>
      </p>
    </AuthCard>
  );
}
