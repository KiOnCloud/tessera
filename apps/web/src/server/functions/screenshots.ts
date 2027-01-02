import { createServerFn } from "@tanstack/react-start";
import { guardedProject } from "../guard";
import { fields, type ProjectInput, slugOf, text } from "../input";
import { platform } from "../platform";
import { deleteScreenshot, listScreenshots } from "../repo/screenshots";

export const listScreenshotsFn = createServerFn({ method: "GET" })
  .validator((input: ProjectInput) => ({
    ...slugOf(input),
    keyId: text(fields(input).keyId, "field.key", 60),
  }))
  .handler(
    guardedProject("screenshot.list", ({ data, project }) =>
      listScreenshots(platform.db, project, data.keyId),
    ),
  );

export const deleteScreenshotFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => ({
    ...slugOf(input),
    id: text(fields(input).id, "field.screenshot", 60),
  }))
  .handler(
    guardedProject("screenshot.update", ({ data, project }) =>
      deleteScreenshot(platform, project, data.id),
    ),
  );
