import { useText } from "~/hooks/use-text";

type AiDataNoteProps = { className: string; otherCompanies: readonly string[] };

export function AiDataNote({ className, otherCompanies }: AiDataNoteProps) {
  const t = useText();
  const companies = otherCompanies.join(", ");
  return (
    <p className={className}>
      {t("ai.dataNote")}
      {companies === "" ? null : ` ${t("ai.dataNoteSecond", { companies })}`}
    </p>
  );
}
