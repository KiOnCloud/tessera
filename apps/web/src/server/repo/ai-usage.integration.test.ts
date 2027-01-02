import { expect, test } from "vitest";
import { sellPlans } from "../../../test/billing-fixture";
import { createProjectFixture, now } from "../../../test/project-fixture";
import { workspacePlan } from "../db/schema";
import { readAllowance, readUsage, releaseTiles, reserveTiles } from "./ai-usage";
import { readWorkspacePlan } from "./plan";

const MONTH = "2026-03";

async function credits(bought: number) {
  const { db, workspaceId } = await createProjectFixture();
  sellPlans(db);
  await readWorkspacePlan(db, workspaceId, now);
  await db.update(workspacePlan).set({ creditsLeft: bought });
  const reserve = (tiles: number, limit: number | null = null) =>
    reserveTiles(db, workspaceId, MONTH, { tiles, limit }, now);
  const left = async () => {
    const { creditsLeft } = await readWorkspacePlan(db, workspaceId, now);
    const { tiles } = await readUsage(db, workspaceId, MONTH);
    const { left: allowed } = await readAllowance(db, workspaceId, MONTH, null, now);
    return { used: tiles, bought: creditsLeft, allowed };
  };
  const release = (tiles: number) => releaseTiles(db, workspaceId, MONTH, tiles);
  return { db, workspaceId, reserve, left, release };
}

test("the credits of the plan go first, then the bought ones, and a failed call gives back both", async () => {
  const { reserve, left, release } = await credits(3);
  expect(await left()).toEqual({ used: 0, bought: 3, allowed: 5 });
  expect(await reserve(1)).toBe("reserved");
  expect(await left()).toEqual({ used: 1, bought: 3, allowed: 4 });
  expect(await reserve(3)).toBe("reserved");
  expect(await left()).toEqual({ used: 4, bought: 1, allowed: 1 });
  expect(await reserve(2)).toBe("no-credits");
  expect(await left()).toEqual({ used: 4, bought: 1, allowed: 1 });
  await release(3);
  expect(await left()).toEqual({ used: 1, bought: 3, allowed: 4 });
});

test("two requests at once cannot both take the last credit", async () => {
  const { reserve, left } = await credits(0);
  await reserve(1);
  expect((await Promise.all([reserve(1), reserve(1)])).sort()).toEqual(["no-credits", "reserved"]);
  expect(await left()).toEqual({ used: 2, bought: 0, allowed: 0 });
});

test("the limit of the operator still holds above the plan", async () => {
  const { db, workspaceId, reserve, left } = await credits(50);
  expect(await reserve(4, 5)).toBe("reserved");
  expect(await reserve(2, 5)).toBe("month-full");
  expect(await left()).toMatchObject({ used: 4, bought: 48 });
  expect(await readAllowance(db, workspaceId, MONTH, 5, now)).toMatchObject({
    usage: { tiles: 4 },
    left: 1,
  });
});
