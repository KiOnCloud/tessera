import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import { FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import { endPlanLeftBehindFn } from "~/server/functions/plan";
import type { PlanLeftBehind } from "~/server/repo/plan";

export function PlansLeftBehind({ plans }: { plans: readonly PlanLeftBehind[] }) {
  const t = useText();
  const router = useRouter();
  const [hasEnded, setHasEnded] = useState(false);
  const end = useSubmit(async (workspaceId: string) => {
    await endPlanLeftBehindFn({ data: { workspaceId } });
    setHasEnded(true);
    await router.invalidate();
  });
  if (plans.length === 0 && !hasEnded) return null;

  return (
    <section className="card" aria-labelledby="plans-left-heading">
      <h2 id="plans-left-heading">{t("profile.plans.title")}</h2>
      {plans.length === 0 ? null : <p className="muted">{t("profile.plans.about")}</p>}
      <div className="row-actions">
        {plans.map(({ workspaceId, workspaceName }) => (
          <Button
            key={workspaceId}
            variant="danger"
            disabled={end.pending}
            onClick={() => void end.run(workspaceId)}
          >
            {t("profile.plans.end", { workspace: workspaceName })}
          </Button>
        ))}
      </div>
      <p role="status" className="field-hint">
        {hasEnded ? t("profile.plans.ended") : ""}
      </p>
      <FormError message={end.error} />
    </section>
  );
}
