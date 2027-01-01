import { platform } from "../platform";
import { type JobDeps, runDueJobs, scheduleRepeating } from "./run";
import { work } from "./work";

const deps: JobDeps = {
  db: platform.db,
  storage: platform.storage,
  mailer: platform.mailer,
  secret: platform.env.authSecret,
  sendOutbound: platform.sendOutbound,
  ai: platform.env.ai,
  clock: () => new Date(),
};

export async function runJobs(): Promise<void> {
  await scheduleRepeating(deps, work);
  await runDueJobs(deps, work);
}

export function runJobsSoon(): void {
  platform.afterResponse(runDueJobs(deps, work, { leaveSlow: true }));
}
