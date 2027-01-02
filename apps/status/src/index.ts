import fontsCss from "../../web/src/styles/fonts.css";
import tokensCss from "../../web/src/styles/tokens.css";
import { runChecks, type StatusEnv } from "./checks";
import pageCss from "./page.css";
import { respond } from "./respond";

const STYLE = [fontsCss, tokensCss.replace('@import "./fonts.css";', ""), pageCss].join("\n");

export default {
  fetch: (request, env) => respond(request, env, STYLE),
  scheduled: ({ scheduledTime }, env) => runChecks(env, scheduledTime),
} satisfies ExportedHandler<StatusEnv>;
