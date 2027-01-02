import { createServerFn } from "@tanstack/react-start";
import { guardedProject } from "../guard";
import { type ProjectInput, slugOf } from "../input";
import { platform } from "../platform";
import { addWebsite, listWebsites, removeWebsite } from "../repo/websites";
import { websiteOf } from "../website-input";

const websiteIn = (input: ProjectInput) => ({
  ...slugOf(input),
  website: websiteOf(input.website),
});

export const listWebsitesFn = createServerFn({ method: "GET" })
  .validator(slugOf)
  .handler(
    guardedProject("website.list", async ({ project }) => listWebsites(platform.db, project)),
  );

export const addWebsiteFn = createServerFn({ method: "POST" })
  .validator(websiteIn)
  .handler(
    guardedProject("website.update", async ({ data, project, user }) =>
      addWebsite(platform.db, project, data.website, { actorId: user.id, now: new Date() }),
    ),
  );

export const removeWebsiteFn = createServerFn({ method: "POST" })
  .validator(websiteIn)
  .handler(
    guardedProject("website.update", async ({ data, project }) =>
      removeWebsite(platform.db, project, data.website),
    ),
  );
