import { networkOf } from "../client-network";
import { platform } from "../platform";
import { siteOrigin } from "../request";
import type { OAuthDeps } from "./oauth";

export const connectDeps = (headers: Headers): OAuthDeps => ({
  db: platform.db,
  origin: siteOrigin(),
  readPage: platform.readOutbound,
  network: networkOf(headers, platform.env.clientAddressHeader),
  now: new Date(),
});
