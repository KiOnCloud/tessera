import { useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import { Field, FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import type { TextKey } from "~/i18n/text";
import {
  requestCode,
  type SignInOptions,
  signInWithCode,
  startProvider,
} from "~/server/functions/account";

type Provider = SignInOptions["providers"][number];

export const PROVIDER_NAMES: Record<Provider, TextKey> = {
  google: "provider.google",
  github: "provider.github",
};

type OtherWaysProps = {
  options: SignInOptions;
  next: string;
  email?: string;
  asksName?: boolean;
};

type Asked = { request: string; email: string };
type Question = { code: string; createdAs: string };

export function OtherWays({ options, next, email, asksName = false }: OtherWaysProps) {
  const t = useText();
  const [byCode, setByCode] = useState(false);
  const leave = useSubmit(async (provider: Provider) => {
    const { url } = await startProvider({ data: { provider, next } });
    if (url !== null) window.location.assign(url);
  });
  if (!options.sendsEmail && options.providers.length === 0) return null;
  return (
    <section className="other-ways" aria-label={t("otherWays.title")}>
      <p className="other-ways-or">{t("otherWays.or")}</p>
      {options.providers.map((provider) => (
        <Button
          key={provider}
          className="btn-large"
          disabled={leave.pending}
          onClick={() => void leave.run(provider)}
        >
          {t("otherWays.continueWith", { provider: { key: PROVIDER_NAMES[provider] } })}
        </Button>
      ))}
      <FormError message={leave.error} />
      {options.sendsEmail && !byCode ? (
        <Button className="btn-large" onClick={() => setByCode(true)}>
          {t("otherWays.emailCode")}
        </Button>
      ) : null}
      {byCode ? <CodeForm next={next} email={email} asksName={asksName} /> : null}
    </section>
  );
}

function CodeForm({ next, email, asksName }: { next: string; email?: string; asksName: boolean }) {
  const t = useText();
  const navigate = useNavigate();
  const router = useRouter();
  const [asked, setAsked] = useState<Asked | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);

  const ask = useSubmit(async (form: FormData) => {
    const to = String(form.get("email"));
    const name = form.get("name");
    const { request } = await requestCode({
      data: { email: to, ...(name === null ? {} : { name: String(name) }) },
    });
    setAsked({ request, email: to });
  });
  const enter = useSubmit(async (code: string, otherWays?: "keep" | "end") => {
    if (asked === null) return;
    const answer = await signInWithCode({ data: { request: asked.request, code, otherWays } });
    if (answer.state === "other-ways") {
      setQuestion({ code, createdAs: answer.createdAs });
      return;
    }
    await router.invalidate();
    await navigate({ href: next });
  });
  const again = () => {
    setAsked(null);
    setQuestion(null);
  };

  if (asked !== null && question !== null) {
    return (
      <section className="other-ways-question" aria-label={t("otherWays.question")}>
        <h2>{t("otherWays.question")}</h2>
        <p className="auth-note">{t("otherWays.explain", { name: question.createdAs })}</p>
        <FormError message={enter.error} />
        <Button
          variant="primary"
          disabled={enter.pending}
          onClick={() => void enter.run(question.code, "keep")}
        >
          {t("otherWays.keep")}
        </Button>
        <Button disabled={enter.pending} onClick={() => void enter.run(question.code, "end")}>
          {t("otherWays.end")}
        </Button>
      </section>
    );
  }

  if (asked !== null) {
    return (
      <form
        method="post"
        onSubmit={(event) => {
          event.preventDefault();
          void enter.run(String(new FormData(event.currentTarget).get("code")));
        }}
      >
        <p className="auth-note" role="status">
          {t("otherWays.sent", { email: asked.email })}
        </p>
        <Field
          label={t("otherWays.code")}
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={10}
          required
        />
        <FormError message={enter.error} />
        <Button type="submit" variant="primary" className="btn-large" disabled={enter.pending}>
          {enter.pending ? t("account.signingIn") : t("otherWays.enter")}
        </Button>
        <Button onClick={again}>{t("otherWays.again")}</Button>
      </form>
    );
  }

  return (
    <form
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        void ask.run(new FormData(event.currentTarget));
      }}
    >
      {asksName ? (
        <Field
          label={t("otherWays.yourName")}
          name="name"
          autoComplete="name"
          required
          maxLength={80}
        />
      ) : null}
      <Field
        label={t("otherWays.email")}
        name="email"
        type="email"
        autoComplete="email"
        required
        defaultValue={email}
        readOnly={email !== undefined}
      />
      <FormError message={ask.error} />
      <Button type="submit" variant="primary" className="btn-large" disabled={ask.pending}>
        {ask.pending ? t("account.sending") : t("otherWays.send")}
      </Button>
    </form>
  );
}
