import { buy, changePlan, readPlanPage } from "../src/server/billing/desk";
import { receivePolarEvent } from "../src/server/billing/receive";
import { lookAfterPlans } from "../src/server/jobs/billing";
import type { JobDeps } from "../src/server/jobs/run";
import { readWorkspacePlan } from "../src/server/repo/plan";
import { billingFixture } from "./billing-fixture";
import { addMember, createProjectFixture, now } from "./project-fixture";

export const RETURN_TO = "https://tessera.test/plan";

export async function openShop() {
  const fixture = await createProjectFixture(["vi"]);
  const { db, workspaceId, project } = fixture;
  let time = now.getTime();
  const clock = () => new Date(time);
  const { settings, polar, billing } = billingFixture(db, clock);
  const buyerId = await addMember(db, project, "Mai", { role: "owner" });
  const buyer = { id: buyerId, email: `${buyerId}@tessera.test` };
  const place = { workspaceId, buyer, returnTo: RETURN_TO };
  const pay = async (product: string, seats = 1) => {
    const address = await buy(billing, place, { product, seats }, clock);
    return polar.pay(address.slice(address.lastIndexOf("/") + 1)).entry;
  };
  const deliver = async (type: string, data: Record<string, unknown>, id?: string) => {
    const event = await polar.eventAbout(type, data, id);
    const request = new Request("https://tessera.test/api/polar", event);
    return receivePolarEvent(request, db, settings, polar.asFetch, clock);
  };
  return {
    ...fixture,
    polar,
    billing,
    settings,
    buyer,
    place,
    pay,
    deliver,
    clock,
    pass: (ms: number) => {
      time += ms;
    },
    plan: () => readWorkspacePlan(db, workspaceId, clock()),
    page: (who = buyer) =>
      readPlanPage(billing, { workspaceId, buyer: who, canChange: true }, clock()),
    change: (wanted: Parameters<typeof changePlan>[2]) =>
      changePlan(billing, workspaceId, wanted, clock),
    look: () => lookAfterPlans({}, { db, billing, clock } as JobDeps),
  };
}

export const said = async (response: Response) => {
  const { result }: { result: string } = await response.json();
  return [response.status, result];
};
