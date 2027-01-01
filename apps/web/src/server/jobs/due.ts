import { platform } from "../platform";
import type { Project } from "../repo/projects";
import { noteChange, SETTLE_MS } from "../repo/publications";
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

async function publishSettled(target: Project): Promise<void> {
  if (!(await noteChange(platform.db, target, new Date()))) return;
  await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
  await runDueJobs(deps, work, { leaveSlow: true });
}

export function publishSoon(target: Project): void {
  platform.afterResponse(publishSettled(target));
}

export function runJobsSoon(): void {
  platform.afterResponse(runDueJobs(deps, work, { leaveSlow: true }));
}
