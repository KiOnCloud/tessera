import { createServerFn } from "@tanstack/react-start";
import { KEY_SCOPES } from "../authz";
import { guardedProject } from "../guard";
import { fields, idList, oneOf, type ProjectInput, slugOf, text } from "../input";
import { platform } from "../platform";
import { createApiKey, KEY_NAME_LENGTH, listApiKeys, revokeApiKey } from "../repo/api-keys";

export const listApiKeysFn = createServerFn({ method: "GET" })
  .validator(slugOf)
  .handler(
    guardedProject("apiKey.list", async ({ project }) => {
      return listApiKeys(platform.db, project);
    }),
  );

export const createApiKeyFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => ({
    ...slugOf(input),
    name: text(fields(input).name, "field.keyName", KEY_NAME_LENGTH).trim(),
    scopes: idList(fields(input).scopes, "field.scopes", KEY_SCOPES.length).map((scope) =>
      oneOf(scope, KEY_SCOPES, "field.scope"),
    ),
  }))
  .handler(
    guardedProject("apiKey.create", async ({ data, user, project }) => {
      return createApiKey(platform.db, project, data, user, new Date());
    }),
  );

export const revokeApiKeyFn = createServerFn({ method: "POST" })
  .validator((input: ProjectInput) => ({
    ...slugOf(input),
    keyId: text(fields(input).keyId, "field.apiKey", 60),
  }))
  .handler(
    guardedProject("apiKey.revoke", async ({ data, project }) => {
      await revokeApiKey(platform.db, project, data.keyId, new Date());
      return { revoked: true };
    }),
  );
