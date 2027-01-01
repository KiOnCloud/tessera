import { and, eq, ne } from "drizzle-orm";
import { expect, test } from "vitest";
import { openShop, said } from "../../../test/billing-shop";
import { addMember } from "../../../test/project-fixture";
import { buy, changePlan, endPlanLeftBehind } from "../billing/desk";
import { syncWorkspace } from "../billing/sync";
import { member, workspace } from "../db/schema";
import { deleteAccount, deleteWorkspace } from "./deletion";
import { listPlansLeftBehind } from "./plan";

test("a plan that others still share or pay for does not outlive the last member", async () => {
  const { db, project, polar, billing, buyer, pay, page, plan, place, clock } = await openShop();
  await pay("pro-month");
  await syncWorkspace(billing, place.workspaceId, clock);
  const other = await addMember(db, project, "Nam", { role: "owner" });
  await db.delete(member).where(eq(member.userId, buyer.id));
  const isMine = { workspaceId: place.workspaceId, workspaceName: "Acme" };
  expect(await listPlansLeftBehind(db, buyer.id)).toEqual([isMine]);
  expect(await listPlansLeftBehind(db, other)).toEqual([]);
  await db.delete(member).where(and(ne(member.userId, other), ne(member.userId, buyer.id)));
  await expect(deleteAccount(db, other, clock())).rejects.toMatchObject({ status: 409 });

  const asOther = { workspaceId: place.workspaceId, buyerId: other };
  await expect(endPlanLeftBehind(billing, asOther, clock)).rejects.toMatchObject({ status: 403 });
  await endPlanLeftBehind(billing, { ...asOther, buyerId: buyer.id }, clock);
  expect(polar.live()).toMatchObject([{ cancel_at_period_end: true }]);
  expect(await listPlansLeftBehind(db, buyer.id)).toEqual([]);

  await deleteAccount(db, buyer.id, clock());
  expect((await page()).subscription).toMatchObject({ buyer: null, endsWithPeriod: true });
  await expect(changePlan(billing, place.workspaceId, { kind: "keep" }, clock)).rejects.toThrow(
    "The person who paid has left",
  );
  expect(polar.live()).toMatchObject([{ cancel_at_period_end: true }]);
  expect(await plan()).toMatchObject({ planId: "pro", endsWithPeriod: true });
});

test("a checkout paid after its workspace is gone is charged once, and others are left alone", async () => {
  const { db, polar, billing, place, deliver, look, clock } = await openShop();
  const address = await buy(billing, place, { product: "pro-month", seats: 1 }, clock);
  await deleteWorkspace(db, place.workspaceId, "Acme", clock());
  await db.delete(workspace).where(eq(workspace.id, place.workspaceId));
  const { entry } = polar.pay(address.slice(address.lastIndexOf("/") + 1));
  const elsewhere = { workspace_id: "another", server_id: "another-server" };
  polar.subscriptions.set("other", { ...entry, id: "other", metadata: elsewhere });

  expect(await said(await deliver("subscription.active", entry))).toEqual([200, "ignored"]);
  await look();
  expect(polar.subscriptions.get(String(entry.id))).toMatchObject({ cancel_at_period_end: true });
  expect(polar.subscriptions.get("other")).toMatchObject({ cancel_at_period_end: false });
});
