import type { Billing } from "../billing/sync";
import type { SendOutbound } from "../outbound";
import type { Db, Mailer } from "../platform";
import type { AiSettings } from "../platform/settings";
import type { FileStorage } from "../platform/storage";
import {
  type ClaimedJob,
  claimJob,
  finishJob,
  giveUpJob,
  jobInsert,
  MAX_ATTEMPTS,
  repeatJob,
  retryJob,
} from "../repo/jobs";

export type GuideSettings = {
  origin: string;
  from: string | undefined;
  summaryTo: string | undefined;
};
export type JobDeps = {
  db: Db;
  storage: FileStorage;
  mailer: Mailer | null;
  secret: string | undefined;
  sendOutbound: SendOutbound;
  ai: AiSettings;
  guides?: GuideSettings | null;
  billing?: Billing | null;
  fetch?: typeof fetch;
  clock: () => Date;
};
export type JobOutcome = "done" | "again" | { againAt: Date };
export type JobHandler = (
  payload: Readonly<Record<string, string>>,
  deps: JobDeps,
) => Promise<JobOutcome>;
export type Work = {
  handlers: Readonly<Record<string, JobHandler>>;
  repeating: Readonly<Record<string, number>>;
  slow?: readonly string[];
};

const RUN_FOR_MS = 20_000;

async function runClaimed(deps: JobDeps, work: Work, claimed: ClaimedJob): Promise<void> {
  const every = work.repeating[claimed.kind];
  const next = () => new Date(deps.clock().getTime() + (every ?? 0) * 60_000);
  try {
    const handler = work.handlers[claimed.kind];
    if (handler === undefined) throw new Error("no handler");
    if (claimed.attempts > MAX_ATTEMPTS) throw new Error("the lease ended on the last attempt");
    const outcome = await handler(claimed.payload, deps);
    if (outcome === "again") await repeatJob(deps.db, claimed, deps.clock());
    else if (outcome !== "done") await repeatJob(deps.db, claimed, outcome.againAt);
    else if (every !== undefined) await repeatJob(deps.db, claimed, next());
    else await finishJob(deps.db, claimed);
  } catch (error) {
    const reason = error instanceof Error ? error.name : "unknown";
    console.error(`job ${claimed.kind} failed on attempt ${claimed.attempts}`, reason);
    if (claimed.attempts < MAX_ATTEMPTS) await retryJob(deps.db, claimed, deps.clock());
    else if (every !== undefined) await repeatJob(deps.db, claimed, next());
    else {
      await giveUpJob(deps.db, claimed, deps.clock());
      console.error(`job ${claimed.kind} ${claimed.id} stopped after ${claimed.attempts} attempts`);
    }
  }
}

export async function runDueJobs(
  deps: JobDeps,
  work: Work,
  { leaveSlow = false }: { leaveSlow?: boolean } = {},
): Promise<number> {
  const started = deps.clock().getTime();
  let ran = 0;
  while (deps.clock().getTime() - started < RUN_FOR_MS) {
    const claimed = await claimJob(deps.db, deps.clock(), leaveSlow ? work.slow : []);
    if (claimed === null) break;
    await runClaimed(deps, work, claimed);
    ran++;
  }
  return ran;
}

export async function scheduleRepeating(deps: JobDeps, work: Work): Promise<void> {
  for (const kind of Object.keys(work.repeating)) {
    await jobInsert(deps.db, { id: kind, kind, payload: {}, runAt: deps.clock() });
  }
}
