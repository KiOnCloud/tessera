import { useRouter } from "@tanstack/react-router";
import { CheckField, FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import { saveShowsScreensToAiFn } from "~/server/functions/ai";
import type { Project } from "~/server/repo/projects";

export function ScreensToAi({ project, available }: { project: Project; available: boolean }) {
  const t = useText();
  const router = useRouter();
  const { slug, showsScreensToAi } = project;
  const save = useSubmit(async (shows: boolean) => {
    await saveShowsScreensToAiFn({ data: { slug, shows } });
    await router.invalidate();
  });
  return (
    <>
      <CheckField
        label={t("ai.screens.label")}
        hint={t("ai.screens.hint")}
        checked={showsScreensToAi}
        disabled={save.pending || !(available || showsScreensToAi)}
        onChange={(shows) => void save.run(shows)}
      />
      <FormError message={save.error} />
    </>
  );
}
