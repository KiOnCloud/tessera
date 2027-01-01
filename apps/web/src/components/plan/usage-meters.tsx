import { useFormats, useText } from "~/hooks/use-text";
import type { PlanPage } from "~/server/billing/desk";

type MeterProps = { label: string; used: number; limit: number | null; note?: string | null };

function Meter({ label, used, limit, note = null }: MeterProps) {
  const t = useText();
  const { number } = useFormats();
  const isFull = limit !== null && used >= limit;
  const amount =
    limit === null
      ? t("plan.usedNoLimit", { used: number(used) })
      : t("plan.used", { used: number(used), limit: number(limit) });
  return (
    <div className="plan-meter">
      <p className="plan-meter-name">{label}</p>
      <p>{amount}</p>
      {limit === null ? null : (
        <meter
          className={isFull ? "plan-bar plan-bar-full" : "plan-bar"}
          aria-label={label}
          min={0}
          max={Math.max(limit, 1)}
          value={Math.min(used, Math.max(limit, 1))}
        />
      )}
      {note === null ? null : <p className="muted">{note}</p>}
    </div>
  );
}

export function UsageMeters({ words, credits, seats }: PlanPage) {
  const t = useText();
  const { month } = useFormats();
  return (
    <div className="plan-meters">
      {words.isCounting ? (
        <div className="plan-meter">
          <p className="plan-meter-name">{t("plan.words")}</p>
          <p role="status">{t("plan.counting")}</p>
          <p className="muted">{t("plan.countingNote")}</p>
        </div>
      ) : (
        <Meter label={t("plan.words")} {...words} note={t("plan.wordsNote")} />
      )}
      <Meter
        label={t("plan.creditsIn", { month: month(new Date(`${credits.month}-01T00:00:00Z`)) })}
        {...credits}
        note={t("plan.boughtCredits", { count: credits.bought })}
      />
      <Meter label={t("plan.seats")} {...seats} note={t("plan.seatsNote")} />
    </div>
  );
}
