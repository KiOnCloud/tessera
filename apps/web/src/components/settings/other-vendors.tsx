import { useRouter } from "@tanstack/react-router";
import { CheckField, FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useText } from "~/hooks/use-text";
import type { AiStatus } from "~/server/ai/usage";
import { allowVendorsFn } from "~/server/functions/ai";

type SecondLook = NonNullable<AiStatus["secondLook"]>;

export function OtherVendors({
  secondLook,
  isOwner,
}: {
  secondLook: SecondLook;
  isOwner: boolean;
}) {
  const t = useText();
  const router = useRouter();
  const named = {
    companies: secondLook.companies.join(", "),
    models: secondLook.models.join(", "),
  };
  const save = useSubmit(async (allowed: boolean) => {
    await allowVendorsFn({ data: { allowed } });
    await router.invalidate();
  });
  return (
    <>
      <CheckField
        label={t("ai.second.label", named)}
        hint={isOwner ? t("ai.second.hint", named) : t("ai.second.ownersOnly", named)}
        checked={secondLook.allowed}
        disabled={save.pending || !isOwner}
        onChange={(allowed) => void save.run(allowed)}
      />
      <FormError message={save.error} />
    </>
  );
}
