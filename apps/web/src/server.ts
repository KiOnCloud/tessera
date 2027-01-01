import handler, { createServerEntry } from "@tanstack/react-start/server-entry";
import { runJobs } from "./server/jobs/due";
import { platform } from "./server/platform";
import { answerPublicPage } from "./server/site/serve";

platform.everyMinute(runJobs);

const { env } = platform;

function publicPage(request: Request): Response | null {
  if (!env.features.includes("public-pages")) return null;
  return answerPublicPage(request, {
    origin: env.appUrl ?? new URL(request.url).origin,
    isOpenForSignUp: env.signupMode === "open",
    links: env.siteLinks,
    statusUrl: env.statusUrl,
  });
}

const entry = createServerEntry({
  fetch: async (request) => publicPage(request) ?? handler.fetch(request),
});

export default { ...entry, scheduled: runJobs };
