import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { OtherWays } from "~/components/account/other-ways";
import { providerErrorText, readErrorParam } from "~/components/account/provider-error";
import { AuthCard } from "~/components/app/auth-card";
import { Button } from "~/components/ui/button";
import { Field, FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import { getSignInOptions, signIn } from "~/server/functions/account";

export const Route = createFileRoute("/sign-in")({
  validateSearch: (search: Record<string, unknown>): { next?: string; error?: string } => ({
    ...(typeof search.next === "string" && /^\/(?![\\/])/.test(search.next)
      ? { next: search.next }
      : {}),
    ...readErrorParam(search),
  }),
  loader: () => getSignInOptions(),
  component: SignInPage,
});

function SignInPage() {
  const t = useText();
  const navigate = useNavigate();
  const { next = "/", error: problem } = Route.useSearch();
  const options = Route.useLoaderData();
  const router = useRouter();
  const { run, pending, error } = useSubmit(async (form: FormData) => {
    await signIn({
      data: { email: String(form.get("email")), password: String(form.get("password")) },
    });
    await router.invalidate();
    await navigate({ href: next });
  });

  return (
    <AuthCard title={t("account.signIn")}>
      {problem === undefined ? null : <FormError message={t(providerErrorText(problem))} />}
      <form
        method="post"
        onSubmit={(event) => {
          event.preventDefault();
          void run(new FormData(event.currentTarget));
        }}
      >
        <Field label={t("common.email")} name="email" type="email" autoComplete="email" required />
        <Field
          label={t("common.password")}
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
        <FormError message={error} />
        <Button type="submit" variant="primary" className="btn-large" disabled={pending}>
          {pending ? t("account.signingIn") : t("account.signIn")}
        </Button>
      </form>
      <OtherWays options={options} next={next} />
      <p className="auth-links">
        <Link to="/forgot-password">{t("account.forgot")}</Link>
        <Link to="/sign-up">{t("account.createTitle")}</Link>
        {options.statusUrl === null ? null : <a href={options.statusUrl}>{t("nav.status")}</a>}
      </p>
    </AuthCard>
  );
}
