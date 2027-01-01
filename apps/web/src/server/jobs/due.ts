import { billingWith } from "../billing/sync";
import { platform } from "../platform";
import type { Project } from "../repo/projects";
import { noteChange, SETTLE_MS } from "../repo/publications";
import { type GuideSettings, type JobDeps, runDueJobs, scheduleRepeating } from "./run";
import { workFor } from "./work";

const { env } = platform;
const guides: GuideSettings | null =
  env.features.includes("guide-emails") && env.appUrl !== undefined
    ? { origin: env.appUrl, from: env.guideMailFrom, summaryTo: env.summaryTo }
    : null;
const billing = env.billing === null ? null : billingWith(platform.db, env.billing);
const work = workFor(guides, billing !== null);

const deps: JobDeps = {
  db: platform.db,
  storage: platform.storage,
  mailer: platform.mailer,
  secret: env.authSecret,
  sendOutbound: platform.sendOutbound,
  ai: env.ai,
  guides,
  billing,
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
