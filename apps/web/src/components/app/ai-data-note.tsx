import { useText } from "~/hooks/use-text";
export function AiDataNote({ className }: { className: string }) {
  const t = useText();
  return <p className={className}>{t("ai.dataNote")}</p>;
}
