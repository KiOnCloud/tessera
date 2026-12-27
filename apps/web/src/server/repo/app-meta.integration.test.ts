import { createTestDb } from "tessera:test-db";
import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { appMeta } from "../db/schema";
import { recordHealthCheck } from "./app-meta";

test("each health check increments the count and stores its time", async () => {
  const db = await createTestDb();

  const first = await recordHealthCheck(db, new Date("2026-01-01T00:00:00.000Z"));
  const second = await recordHealthCheck(db, new Date("2026-01-02T00:00:00.000Z"));

  expect(first).toEqual({ checks: 1, lastCheckedAt: "2026-01-01T00:00:00.000Z" });
  expect(second).toEqual({ checks: 2, lastCheckedAt: "2026-01-02T00:00:00.000Z" });
});

test("a database created for a test starts empty", async () => {
  const db = await createTestDb();

  expect(await db.select().from(appMeta)).toEqual([]);
});

test("a batch with a failing statement writes nothing", async () => {
  const db = await createTestDb();
  const now = new Date("2026-01-01T00:00:00.000Z");
  const row = { key: "duplicate", value: "first", updatedAt: now };

  await expect(
    db.batch([
      db.insert(appMeta).values({ key: "kept-out", value: "x", updatedAt: now }),
      db.insert(appMeta).values(row),
      db.insert(appMeta).values(row),
    ]),
  ).rejects.toThrow();

  expect(await db.select().from(appMeta).where(eq(appMeta.key, "kept-out"))).toEqual([]);
});
