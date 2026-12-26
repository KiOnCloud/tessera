import { createServerFn } from "@tanstack/react-start";
import { guarded } from "../guard";
import { fields, text } from "../input";
import { platform } from "../platform";
import { createApiKey, KEY_NAME_LENGTH, listApiKeys, revokeApiKey } from "../repo/api-keys";
import { requireProject } from "../repo/projects";

const slugOf = (input: unknown) => ({ slug: text(fields(input).slug, "Project", 60) });

export const listApiKeysFn = createServerFn({ method: "GET" })
  .validator(slugOf)
  .handler(
    guarded("apiKey.list", async ({ data, membership }) => {
      const project = await requireProject(platform.db, membership.workspaceId, data.slug);
      return listApiKeys(platform.db, project);
    }),
  );

export const createApiKeyFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({
    ...slugOf(input),
    name: text(fields(input).name, "Key name", KEY_NAME_LENGTH).trim(),
  }))
  .handler(
    guarded("apiKey.create", async ({ data, membership }) => {
      const project = await requireProject(platform.db, membership.workspaceId, data.slug);
      return createApiKey(platform.db, project, data.name, new Date());
    }),
  );

export const revokeApiKeyFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({
    ...slugOf(input),
    keyId: text(fields(input).keyId, "API key", 60),
  }))
  .handler(
    guarded("apiKey.revoke", async ({ data, membership }) => {
      const project = await requireProject(platform.db, membership.workspaceId, data.slug);
      await revokeApiKey(platform.db, project, data.keyId, new Date());
      return { revoked: true };
    }),
  );
