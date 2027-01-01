import { platform } from "../platform";
import { type JobDeps, runDueJobs, scheduleRepeating } from "./run";
import { work } from "./work";

const deps: JobDeps = {
  db: platform.db,
  storage: platform.storage,
  clock: () => new Date(),
};

export async function runJobs(): Promise<void> {
  await scheduleRepeating(deps, work);
  await runDueJobs(deps, work);
}

export function runJobsSoon(): void {
  platform.afterResponse(runDueJobs(deps, work));
}
