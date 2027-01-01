import { Fragment } from "react";
import { AiDataNote } from "~/components/app/ai-data-note";
import { useFormats, useText } from "~/hooks/use-text";
import type { AiStatus } from "~/server/ai/usage";
import type { Project } from "~/server/repo/projects";
import { AutoDraft } from "./auto-draft";
import { OtherVendors } from "./other-vendors";
import { ScreensToAi } from "./screens-to-ai";

type AiSectionProps = {
  status: AiStatus;
  project: Project;
  maySetUp: boolean;
  isOwner: boolean;
};

export function AiSection({ status, project, maySetUp, isOwner }: AiSectionProps) {
  const t = useText();
  const { month } = useFormats();
  return (
    <section className="card" aria-labelledby="ai-heading">
      <h2 id="ai-heading">{t("ai.settings.heading")}</h2>
      {status.available ? (
        <p className="muted">{t("ai.settings.about")}</p>
      ) : (
        <p className="note">{t("ai.settings.off")}</p>
      )}
      <dl className="facts">
        <dt>{t("ai.settings.model")}</dt>
        <dd>
          <code>{status.model}</code>
        </dd>
        <dt>
          {t("ai.settings.usedIn", { month: month(new Date(`${status.month}-01T00:00:00Z`)) })}
        </dt>
        <dd>
          {status.limit === null
            ? t("ai.settings.noLimit", { used: status.tiles })
            : t("ai.settings.ofLimit", { used: status.tiles, limit: status.limit })}
        </dd>
        <dt>{t("ai.settings.tokens")}</dt>
        <dd>
          {t("ai.settings.tokenCounts", {
            input: status.inputTokens,
            output: status.outputTokens,
          })}
        </dd>
        {status.models.length > 1
          ? status.models.map(({ vendor, model, inputTokens, outputTokens }) => (
              <Fragment key={`${vendor}/${model}`}>
                <dt>
                  <code>{model}</code>
                </dt>
                <dd>
                  {t("ai.settings.tokenCounts", { input: inputTokens, output: outputTokens })}
                </dd>
              </Fragment>
            ))
          : null}
      </dl>
      {status.limitReached ? (
        <p className="form-error" role="status">
          {t("ai.settings.limitReached")}
        </p>
      ) : null}
      {maySetUp ? (
        <>
          <AutoDraft project={project} status={status} />
          <ScreensToAi project={project} available={status.available} />
        </>
      ) : null}
      {status.secondLook === null ? null : (
        <OtherVendors secondLook={status.secondLook} isOwner={isOwner} />
      )}
      <AiDataNote
        className="note"
        otherCompanies={status.secondLook?.allowed ? status.secondLook.companies : []}
      />
    </section>
  );
}
