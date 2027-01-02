import { createTestDb, createTestStorage } from "tessera:test-db";
import { expect, test } from "vitest";
import { nothingLeaves, withoutAi } from "../../../test/project-fixture";
import { job } from "../db/schema";
import {
  claimJob,
  countFailedJobs,
  finishJob,
  jobInsert,
  LEASE_MS,
  MAX_ATTEMPTS,
} from "../repo/jobs";
import { type JobDeps, type JobHandler, runDueJobs, scheduleRepeating, type Work } from "./run";

const start = new Date("2026-03-01T09:00:00.000Z").getTime();

async function setUp() {
  let time = start;
  const deps: JobDeps = {
    db: await createTestDb(),
    storage: await createTestStorage(),
    mailer: null,
    sendOutbound: nothingLeaves,
    secret: "a secret for tests",
    ai: withoutAi,
    clock: () => new Date(time),
  };
  return {
    deps,
    pass: (ms: number) => {
      time += ms;
    },
  };
}

const only = (run: JobHandler, every?: number): Work => ({
  handlers: { test: run },
  repeating: every === undefined ? {} : { test: every },
});

const add = (deps: JobDeps, id: string) =>
  jobInsert(deps.db, { id, kind: "test", payload: { id }, runAt: deps.clock() });

test("workers that look for work at the same time run each job once", async () => {
  const { deps } = await setUp();
  for (const id of ["a", "b", "c", "a"]) await add(deps, id);
  const ran: string[] = [];
  const work = only(async ({ id = "" }) => {
    ran.push(id);
    return "done";
  });
  await Promise.all([runDueJobs(deps, work), runDueJobs(deps, work), runDueJobs(deps, work)]);
  expect(ran.sort()).toEqual(["a", "b", "c"]);
  expect(await deps.db.select().from(job)).toEqual([]);
});

test("a job waits for its time", async () => {
  const { deps, pass } = await setUp();
  await jobInsert(deps.db, {
    kind: "test",
    payload: {},
    runAt: new Date(start + 60_000),
  });
  expect(
    await runDueJobs(
      deps,
      only(async () => "done"),
    ),
  ).toBe(0);
  pass(60_000);
  expect(
    await runDueJobs(
      deps,
      only(async () => "done"),
    ),
  ).toBe(1);
});

test("a job runs again when its worker disappears, and the late worker cannot finish it", async () => {
  const { deps, pass } = await setUp();
  await add(deps, "a");
  const lost = await claimJob(deps.db, deps.clock());
  expect(await claimJob(deps.db, deps.clock())).toBeNull();
  pass(LEASE_MS);
  const second = await claimJob(deps.db, deps.clock());
  expect(second).toMatchObject({ id: "a", attempts: 2 });
  if (lost !== null) await finishJob(deps.db, lost);
  expect(await deps.db.select().from(job)).toHaveLength(1);
  if (second !== null) await finishJob(deps.db, second);
  expect(await deps.db.select().from(job)).toEqual([]);
});

test("a job that keeps failing waits longer each time and stops after five attempts", async () => {
  const { deps, pass } = await setUp();
  await add(deps, "a");
  let attempts = 0;
  const failing = only(async () => {
    attempts++;
    throw new Error("no");
  });
  const waits: number[] = [];
  for (let round = 0; round < 200 && (await countFailedJobs(deps.db)) === 0; round++) {
    const before = attempts;
    await runDueJobs(deps, failing);
    if (attempts > before) waits.push(round);
    pass(30_000);
  }
  expect(attempts).toBe(MAX_ATTEMPTS);
  expect(waits).toEqual([0, 1, 3, 7, 15]);
  expect(await countFailedJobs(deps.db)).toBe(1);
  expect(await runDueJobs(deps, failing)).toBe(0);
});

test("long work goes on in parts without counting as a failure", async () => {
  const { deps } = await setUp();
  await add(deps, "a");
  let parts = 0;
  const ran = await runDueJobs(
    deps,
    only(async () => (++parts < 8 ? "again" : "done")),
  );
  expect([ran, parts]).toEqual([8, 8]);
  expect(await deps.db.select().from(job)).toEqual([]);
});

test("repeating work runs once per period, also after it failed", async () => {
  const { deps, pass } = await setUp();
  let runs = 0;
  const hourly = only(async () => {
    runs++;
    if (runs > 2) throw new Error("no");
    return "done";
  }, 60);
  const tick = async () => {
    await scheduleRepeating(deps, hourly);
    await runDueJobs(deps, hourly);
  };
  await tick();
  await tick();
  expect(runs).toBe(1);
  pass(60 * 60_000);
  await tick();
  expect(runs).toBe(2);
  for (let minute = 0; minute < 180; minute++) {
    pass(60_000);
    await tick();
  }
  expect(runs).toBeGreaterThan(2 + MAX_ATTEMPTS);
  expect(await countFailedJobs(deps.db)).toBe(0);
});
