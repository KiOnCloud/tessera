import { useQuery } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { CheckField, FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import type { AiStatus } from "~/server/ai/usage";
import { countRejectedDraftsFn, saveAutoDraftFn } from "~/server/functions/ai";
import type { Project } from "~/server/repo/projects";

export function AutoDraft({ project, status }: { project: Project; status: AiStatus }) {
  const t = useText();
  const router = useRouter();
  const { slug, autoDraft } = project;
  const rejected = useQuery({
    queryKey: ["rejected-drafts", slug],
    queryFn: () => countRejectedDraftsFn({ data: { slug } }),
    enabled: autoDraft,
  });
  const save = useSubmit(async (next: boolean) => {
    await saveAutoDraftFn({ data: { slug, autoDraft: next } });
    await router.invalidate();
  });
  const count = rejected.data ?? 0;
  return (
    <>
      <CheckField
        label={t("ai.auto.label")}
        hint={t("ai.auto.hint")}
        checked={autoDraft}
        disabled={save.pending || !(status.available || autoDraft)}
        onChange={(next) => void save.run(next)}
      />
      {autoDraft && status.limitReached ? (
        <p className="form-error" role="status">
          {t("ai.auto.limitReached")}
        </p>
      ) : null}
      {autoDraft && count > 0 ? <p className="note">{t("ai.auto.rejected", { count })}</p> : null}
      <FormError message={save.error} />
    </>
  );
}
