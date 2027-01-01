import { getRequest } from "@tanstack/react-start/server";
import { tanstackStartCookies } from "better-auth/tanstack-start";
import { createAuth } from "./auth";
import { platform } from "./platform";
import type { TeamDeps } from "./team";

export const siteOrigin = () => platform.env.appUrl ?? new URL(getRequest().url).origin;

export const auth = createAuth(
  {
    db: platform.db,
    settings: platform.env,
    mailer: platform.mailer,
    afterResponse: platform.afterResponse,
    resetPasswordUrl: (token) => `${siteOrigin()}/reset-password/${token}`,
  },
  [tanstackStartCookies()],
);

export const team: TeamDeps = {
  db: platform.db,
  auth,
  mailer: platform.mailer,
  afterResponse: platform.afterResponse,
  inviteUrl: (token) => `${siteOrigin()}/invite/${token}`,
};
