import { Button } from "~/components/ui/button";
import { useFormats, useText } from "~/hooks/use-text";
import type { PlanPage } from "~/server/billing/desk";

type SubscriptionSectionProps = {
  page: PlanPage;
  disabled: boolean;
  onPortal: () => void;
  onSeats: () => void;
  onEnd: () => void;
  onKeep: () => void;
};

export function SubscriptionSection(props: SubscriptionSectionProps) {
  const { page, disabled, onPortal, onSeats, onEnd, onKeep } = props;
  const t = useText();
  const { day } = useFormats();
  const { subscription, canChange } = page;
  if (subscription === null) return null;
  const date = subscription.periodEndsAt === null ? "" : day(subscription.periodEndsAt);
  const { next, endsWithPeriod } = subscription;
  const state = endsWithPeriod
    ? t("plan.ends", { date })
    : next === null
      ? t("plan.renews", { date })
      : t("plan.changes", { name: next.name, period: t(`plan.period.${next.period}`), date });
  return (
    <section className="card" aria-labelledby="payment-heading">
      <h2 id="payment-heading">{t("plan.payment")}</h2>
      {subscription.status === "past_due" ? (
        <p className="form-error" role="status">
          {t("plan.pastDue")}
        </p>
      ) : null}
      <p>{state}</p>
      <p className="muted">
        {subscription.isBuyer
          ? t("plan.paidByYou")
          : t("plan.paidBy", { name: subscription.buyer ?? t("history.someone") })}
      </p>
      {canChange ? (
        <div className="row-actions">
          {subscription.isBuyer ? (
            <Button disabled={disabled} onClick={onPortal}>
              {t("plan.portal")}
            </Button>
          ) : null}
          {subscription.sellsSeats && !endsWithPeriod ? (
            <Button disabled={disabled} onClick={onSeats}>
              {t("plan.changeSeats")}
            </Button>
          ) : null}
          {(endsWithPeriod || next !== null) && subscription.buyer !== null ? (
            <Button variant="primary" disabled={disabled} onClick={onKeep}>
              {t("plan.keep")}
            </Button>
          ) : null}
          {endsWithPeriod ? null : (
            <Button variant="danger" disabled={disabled} onClick={onEnd}>
              {t("plan.end")}
            </Button>
          )}
        </div>
      ) : null}
    </section>
  );
}
