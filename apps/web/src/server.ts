import handler, { createServerEntry } from "@tanstack/react-start/server-entry";
import { offersOf } from "./server/billing/desk";
import { runJobs } from "./server/jobs/due";
import { platform } from "./server/platform";
import { answerPricing } from "./server/site/pricing";
import { answerPublicPage } from "./server/site/serve";

platform.everyMinute(runJobs);

const { env } = platform;

function publicPage(request: Request): Response | Promise<Response> | null {
  if (!env.features.includes("public-pages")) return null;
  const { billing } = env;
  const settings = {
    origin: env.appUrl ?? new URL(request.url).origin,
    isOpenForSignUp: env.signupMode === "open",
    links: env.siteLinks,
    statusUrl: env.statusUrl,
    plans: billing === null ? null : () => offersOf(billing, new Date()),
  };
  return answerPublicPage(request, settings) ?? answerPricing(request, settings);
}

const entry = createServerEntry({
  fetch: async (request) => publicPage(request) ?? handler.fetch(request),
});

export default { ...entry, scheduled: runJobs };
