import handler, { createServerEntry } from "@tanstack/react-start/server-entry";
import { runJobs } from "./server/jobs/due";
import { platform } from "./server/platform";

platform.everyMinute(runJobs);

const entry = createServerEntry({ fetch: (request) => handler.fetch(request) });

export default { ...entry, scheduled: runJobs };
