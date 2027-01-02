import { createServerFn } from "@tanstack/react-start";
import { can } from "../authz";
import {
  buy,
  changePlan,
  endPlanLeftBehind,
  type PlanChange,
  readPlanPage,
  visitPortal,
} from "../billing/desk";
import { billingWith, syncWorkspace } from "../billing/sync";
import { FeatureOff } from "../features";
import { guarded } from "../guard";
import { fields, oneOf, text, wholeNumber } from "../input";
import { platform } from "../platform";
import { listPlansLeftBehind } from "../repo/plan";
import { siteOrigin } from "../request";

const clock = () => new Date();
const returnTo = (after: "paid" | "back") =>
  `${siteOrigin()}/plan${after === "paid" ? "?paid=true" : ""}`;

function billingDesk() {
  const { db, env } = platform;
  if (env.billing === null) throw new FeatureOff();
  return billingWith(db, env.billing);
}

export const getPlanFn = createServerFn({ method: "GET" }).handler(
  guarded("plan.read", ({ user, membership }) =>
    readPlanPage(
      billingDesk(),
      {
        workspaceId: membership.workspaceId,
        buyer: user,
        canChange: can(membership.role, "plan.change"),
      },
      clock(),
    ),
  ),
);

export const refreshPlanFn = createServerFn({ method: "POST" }).handler(
  guarded("plan.change", ({ membership }) =>
    syncWorkspace(billingDesk(), membership.workspaceId, clock),
  ),
);

export const buyFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const body = fields(input);
    return {
      product: text(body.product, "field.product"),
      seats: wholeNumber(body.seats, "field.seats"),
    };
  })
  .handler(
    guarded("plan.change", ({ data, user, membership: { workspaceId } }) =>
      buy(billingDesk(), { workspaceId, buyer: user, returnTo: returnTo("paid") }, data, clock),
    ),
  );

const CHANGES = ["plan", "seats", "end", "keep"] as const;

export const changePlanFn = createServerFn({ method: "POST" })
  .validator((input: unknown): PlanChange => {
    const body = fields(input);
    const kind = oneOf(body.kind, CHANGES, "field.planChange");
    if (kind === "plan") return { kind, product: text(body.product, "field.product") };
    if (kind === "seats") return { kind, seats: wholeNumber(body.seats, "field.seats") };
    return { kind };
  })
  .handler(
    guarded("plan.change", ({ data, membership }) =>
      changePlan(billingDesk(), membership.workspaceId, data, clock),
    ),
  );

export const listPlansLeftBehindFn = createServerFn({ method: "GET" }).handler(
  guarded("account.update", ({ user }) => listPlansLeftBehind(platform.db, user.id)),
);

export const endPlanLeftBehindFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({
    workspaceId: text(fields(input).workspaceId, "field.workspace"),
  }))
  .handler(
    guarded("account.update", ({ data: { workspaceId }, user }) =>
      endPlanLeftBehind(billingDesk(), { workspaceId, buyerId: user.id }, clock),
    ),
  );

export const visitPortalFn = createServerFn({ method: "POST" }).handler(
  guarded("plan.change", ({ user, membership: { workspaceId } }) =>
    visitPortal(billingDesk(), { workspaceId, buyer: user, returnTo: returnTo("back") }, clock()),
  ),
);
