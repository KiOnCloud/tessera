import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import { FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import {
  type AccountWays,
  connectProviderFn,
  disconnectProviderFn,
  requestPasswordReset,
} from "~/server/functions/account";
import { PROVIDER_NAMES } from "./other-ways";
import { providerErrorText } from "./provider-error";

type WaysInProps = { ways: AccountWays; email: string; problem: string | undefined };

export function WaysIn({ ways, email, problem }: WaysInProps) {
  const t = useText();
  const router = useRouter();
  const [linkSent, setLinkSent] = useState(false);
  const sendLink = useSubmit(async () => {
    await requestPasswordReset({ data: { email } });
    setLinkSent(true);
  });
  const change = useSubmit(async ({ id, connected }: AccountWays["providers"][number]) => {
    if (connected) {
      await disconnectProviderFn({ data: { provider: id } });
      await router.invalidate();
      return;
    }
    const { url } = await connectProviderFn({ data: { provider: id } });
    window.location.assign(url);
  });

  return (
    <section className="card" aria-labelledby="ways-in-heading">
      <h2 id="ways-in-heading">{t("waysIn.title")}</h2>
      {problem === undefined ? null : <FormError message={t(providerErrorText(problem))} />}
      <ul className="ways-in">
        <li>
          <span>{t("common.password")}</span>
          <span className="muted">{ways.password ? t("waysIn.set") : t("waysIn.notSet")}</span>
          {ways.sendsEmail ? (
            <Button disabled={sendLink.pending || linkSent} onClick={() => void sendLink.run()}>
              {ways.password ? t("waysIn.changePassword") : t("waysIn.choosePassword")}
            </Button>
          ) : null}
        </li>
        {ways.sendsEmail ? (
          <li>
            <span>{t("waysIn.code")}</span>
            <span className="muted">{t("waysIn.codeTo", { email })}</span>
          </li>
        ) : null}
        {ways.providers.map((provider) => {
          const name = { provider: { key: PROVIDER_NAMES[provider.id] } } as const;
          return (
            <li key={provider.id}>
              <span>{t(PROVIDER_NAMES[provider.id])}</span>
              <span className="muted">
                {provider.connected ? t("waysIn.connected") : t("waysIn.notConnected")}
              </span>
              <Button disabled={change.pending} onClick={() => void change.run(provider)}>
                {provider.connected ? t("waysIn.disconnect", name) : t("waysIn.connect", name)}
              </Button>
            </li>
          );
        })}
      </ul>
      <p role="status" className="field-hint">
        {linkSent ? t("waysIn.linkSent", { email }) : ""}
      </p>
      <FormError message={sendLink.error ?? change.error} />
    </section>
  );
}
