import { platform } from "./platform";
import type { Author } from "./repo/comments";
import type { Project } from "./repo/projects";
import { siteOrigin } from "./request";
import type { Talk } from "./talk";

export const talkAs = (project: Project, by: Author): Talk => ({
  db: platform.db,
  project,
  by,
  emailOrigin: platform.mailer === null ? null : siteOrigin(),
  now: new Date(),
});
