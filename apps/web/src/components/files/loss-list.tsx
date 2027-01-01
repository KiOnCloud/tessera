import type { Sample } from "@tessera/core/api";
import type { FormatLoss } from "@tessera/core/formats/types";
import { useText } from "~/hooks/use-text";

type LossListProps = { title: string; losses: Sample<FormatLoss & { lang?: string }> };

export function LossList({ title, losses }: LossListProps) {
  const t = useText();
  if (losses.total === 0) return null;
  const hidden = losses.total - losses.items.length;
  return (
    <details className="preview-list" open>
      <summary>{title}</summary>
      <ul>
        {losses.items.map(({ name, lang, reason }) => (
          <li key={`${lang} ${name} ${reason}`}>
            <code>{name}</code>
            {lang === undefined ? null : ` (${lang})`}: {reason}
          </li>
        ))}
        {hidden > 0 ? <li className="muted">{t("preview.andMore", { count: hidden })}</li> : null}
      </ul>
    </details>
  );
}
