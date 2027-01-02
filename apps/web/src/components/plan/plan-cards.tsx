import { Button } from "~/components/ui/button";
import { useFormats, useText } from "~/hooks/use-text";
import { includedIn, priceFor } from "~/i18n/plan-wording";
import type { PlanOffer, PlanPage } from "~/server/billing/desk";
import { PERIODS, type Period } from "~/server/billing/plans";

export type Choice = { plan: PlanOffer; period: Period; product: string };

type PlanCardsProps = { page: PlanPage; disabled: boolean; onChoose: (choice: Choice) => void };

export function PlanCards({ page, disabled, onChoose }: PlanCardsProps) {
  const t = useText();
  const formats = useFormats();
  const { subscription } = page;
  return (
    <ul className="plan-cards">
      {page.plans.map((plan) => {
        const isCurrent = plan.id === page.planId;
        return (
          <li key={plan.id} className={isCurrent ? "plan-card plan-card-current" : "plan-card"}>
            <h3>{plan.name}</h3>
            {isCurrent ? <p className="role">{t("plan.yours")}</p> : null}
            <ul className="plan-holds">
              {includedIn(t, plan).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            {PERIODS.map((period) => {
              const offer = plan.offers[period];
              if (offer === undefined) return null;
              const isBought = isCurrent && subscription?.period === period;
              const price = priceFor(t, formats, period, offer.price);
              return (
                <div key={period} className="plan-offer">
                  <p>{price}</p>
                  {page.canChange && !isBought ? (
                    <Button
                      variant={subscription === null ? "primary" : "quiet"}
                      disabled={disabled || subscription?.endsWithPeriod === true}
                      aria-label={t("plan.chooseNamed", { name: plan.name, price })}
                      onClick={() => onChoose({ plan, period, product: offer.product })}
                    >
                      {t("plan.choose")}
                    </Button>
                  ) : null}
                </div>
              );
            })}
            {Object.keys(plan.offers).length === 0 ? (
              <p className="muted">{t("plan.price.free")}</p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
