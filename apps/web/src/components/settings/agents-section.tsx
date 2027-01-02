import { type AgentProject, agentAddress, agentPrompt } from "@tessera/core/agent-prompt";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import { FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";

type Copied = "address" | "prompt";

type AgentsSectionProps = { origin: string; project: AgentProject; maySetUp: boolean };

export function AgentsSection({ origin, project, maySetUp }: AgentsSectionProps) {
  const t = useText();
  const [copied, setCopied] = useState<Copied | null>(null);
  const copy = useSubmit(async (what: Copied, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(what);
  });
  const address = agentAddress(origin);
  const prompt = agentPrompt(origin, project);

  return (
    <section className="card" aria-labelledby="agents-heading">
      <h2 id="agents-heading">{t("settings.agents.heading")}</h2>
      <p className="muted">
        {maySetUp ? t("settings.agents.about") : t("settings.agents.aboutAddress")}
      </p>
      <dl className="facts">
        <dt>{t("settings.agents.address")}</dt>
        <dd>
          <code data-testid="agent-address">{address}</code>
        </dd>
      </dl>
      <div className="key-reveal-actions">
        {maySetUp ? (
          <Button variant="primary" onClick={() => void copy.run("prompt", prompt)}>
            {copied === "prompt" ? t("common.copied") : t("settings.agents.copyPrompt")}
          </Button>
        ) : null}
        <Button onClick={() => void copy.run("address", address)}>
          {copied === "address" ? t("common.copied") : t("settings.agents.copyAddress")}
        </Button>
      </div>
      <FormError message={copy.error} />
      {maySetUp ? (
        <details className="agent-prompt">
          <summary>{t("settings.agents.showPrompt")}</summary>
          <pre>{prompt}</pre>
        </details>
      ) : null}
      <p className="field-hint">{t("settings.agents.rights")}</p>
    </section>
  );
}
