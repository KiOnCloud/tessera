import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { ChooseDialog } from "~/components/plan/choose-dialog";
import { type Choice, PlanCards } from "~/components/plan/plan-cards";
import { SubscriptionSection } from "~/components/plan/subscription-section";
import { UsageMeters } from "~/components/plan/usage-meters";
import { Button } from "~/components/ui/button";
import { FormError } from "~/components/ui/field";
import { useSubmit } from "~/hooks/use-submit";
import { useFormats, useText } from "~/hooks/use-text";
import { priceFor } from "~/i18n/plan-wording";
import type { PlanChange } from "~/server/billing/desk";
import {
  buyFn,
  changePlanFn,
  getPlanFn,
  refreshPlanFn,
  visitPortalFn,
} from "~/server/functions/plan";

export const Route = createFileRoute("/_app/plan")({
  validateSearch: (search: Record<string, unknown>): { paid?: true } =>
    search.paid === true ? { paid: true } : {},
  loaderDeps: ({ search }) => ({ isBackFromPaying: search.paid === true }),
  loader: async ({ deps }) => {
    if (deps.isBackFromPaying) await refreshPlanFn().catch(() => undefined);
    return getPlanFn();
  },
  component: PlanRoute,
});

type Asked = { kind: "plan"; choice: Choice } | { kind: "seats" } | { kind: "end" } | null;

const visit = (address: string) => window.location.assign(address);

function PlanRoute() {
  const t = useText();
  const formats = useFormats();
  const page = Route.useLoaderData();
  const { paid } = Route.useSearch();
  const router = useRouter();
  const [asked, setAsked] = useState<Asked>(null);
  const close = () => setAsked(null);

  const change = async (wanted: PlanChange) => {
    await changePlanFn({ data: wanted });
    await router.invalidate();
    close();
  };
  const buy = async (product: string, seats: number) =>
    visit(await buyFn({ data: { product, seats } }));
  const refresh = useSubmit(async () => {
    await refreshPlanFn();
    await router.invalidate();
  });
  const portal = useSubmit(async () => visit(await visitPortalFn()));
  const keep = useSubmit(() => change({ kind: "keep" }));
  const pack = useSubmit((product: string) => buy(product, 1));
  const pending = [refresh, portal, keep, pack].some((action) => action.pending);
  const { subscription, seats } = page;
  const members = Math.max(seats.members, 1);

  const choose = ({ plan, product }: Choice) =>
    subscription === null
      ? (wanted: number) => buy(product, plan.seats === "bought" ? wanted : 1)
      : () => change({ kind: "plan", product });

  return (
    <main className="page">
      <div className="page-heading">
        <h1>{t("nav.plan")}</h1>
      </div>
      {paid && page.canChange ? (
        <div className="note plan-thanks" role="status">
          <p>{t("plan.thanks")}</p>
          <Button disabled={refresh.pending} onClick={() => void refresh.run()}>
            {t("plan.lookAgain")}
          </Button>
        </div>
      ) : null}
      <FormError message={refresh.error ?? portal.error ?? keep.error ?? pack.error} />

      <section className="card" aria-labelledby="usage-heading">
        <h2 id="usage-heading">{t("plan.current", { name: page.planName })}</h2>
        <UsageMeters {...page} />
      </section>

      <SubscriptionSection
        page={page}
        disabled={pending}
        onPortal={() => void portal.run()}
        onSeats={() => setAsked({ kind: "seats" })}
        onEnd={() => setAsked({ kind: "end" })}
        onKeep={() => void keep.run()}
      />

      <section className="card" aria-labelledby="plans-heading">
        <h2 id="plans-heading">{t("plan.plans")}</h2>
        {page.canChange ? null : <p className="muted">{t("plan.onlyOwners")}</p>}
        <PlanCards
          page={page}
          disabled={pending}
          onChoose={(choice) => setAsked({ kind: "plan", choice })}
        />
      </section>

      {page.packs.length > 0 ? (
        <section className="card" aria-labelledby="packs-heading">
          <h2 id="packs-heading">{t("plan.packs")}</h2>
          <p className="muted">{t("plan.packsNote")}</p>
          <ul className="plan-packs">
            {page.packs.map(({ product, credits, price }) => {
              const name = t("plan.pack", { count: credits });
              return (
                <li key={product}>
                  <span>{name}</span>
                  <span className="muted">
                    {price === null
                      ? t("plan.price.atCheckout")
                      : formats.money(price.amount, price.currency)}
                  </span>
                  {page.canChange ? (
                    <Button
                      disabled={pending}
                      aria-label={t("plan.buyNamed", { name })}
                      onClick={() => void pack.run(product)}
                    >
                      {t("plan.buy")}
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {asked?.kind === "plan" ? (
        <ChooseDialog
          title={t("plan.chooseTitle", { name: asked.choice.plan.name })}
          about={
            subscription === null
              ? t("plan.toCheckout")
              : t("plan.changeAbout", {
                  price: priceFor(
                    t,
                    formats,
                    asked.choice.period,
                    asked.choice.plan.offers[asked.choice.period]?.price ?? null,
                  ),
                })
          }
          action={subscription === null ? t("plan.goToCheckout") : t("plan.change")}
          askSeats={
            subscription === null && asked.choice.plan.seats === "bought"
              ? { from: members, now: members }
              : null
          }
          onConfirm={choose(asked.choice)}
          onClose={close}
        />
      ) : null}
      {asked?.kind === "seats" ? (
        <ChooseDialog
          title={t("plan.changeSeats")}
          about={t("plan.seatsAbout")}
          action={t("plan.change")}
          askSeats={{ from: members, now: seats.limit ?? members }}
          onConfirm={(wanted) => change({ kind: "seats", seats: wanted })}
          onClose={close}
        />
      ) : null}
      {asked?.kind === "end" ? (
        <ChooseDialog
          title={t("plan.end")}
          about={t("plan.endAbout")}
          action={t("plan.end")}
          askSeats={null}
          onConfirm={() => change({ kind: "end" })}
          onClose={close}
        />
      ) : null}
    </main>
  );
}
