import { createServerFn } from "@tanstack/react-start";
import { KEY_SCOPES } from "../authz";
import { type Choice, decideAsking, decideLogin, readAsking, readLogin } from "../connect/decide";
import { guarded } from "../guard";
import { fields, idList, oneOf, text } from "../input";
import { platform } from "../platform";
import { endConnection, listConnections } from "../repo/connections";
import { siteOrigin } from "../request";

const requestOf = (input: unknown) => ({
  request: text(fields(input).request, "field.link", 100),
});
const codeOf = (input: unknown) => ({ code: text(fields(input).code, "field.code", 40) });

function choiceOf(input: unknown): { choice: Choice | null } {
  const { choice } = fields(input);
  if (choice === null) return { choice: null };
  const given = fields(choice);
  return {
    choice: {
      workspaceId: text(given.workspaceId, "field.workspace", 60),
      scopes: idList(given.scopes, "field.scopes", KEY_SCOPES.length).map((scope) =>
        oneOf(scope, KEY_SCOPES, "field.scope"),
      ),
    },
  };
}

const depsFor = (userId: string) => ({
  db: platform.db,
  origin: siteOrigin(),
  userId,
  now: new Date(),
});

export const readAskingFn = createServerFn({ method: "GET" })
  .validator(requestOf)
  .handler(
    guarded("connection.approve", ({ data, user }) => readAsking(depsFor(user.id), data.request)),
  );

export const decideAskingFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({ ...requestOf(input), ...choiceOf(input) }))
  .handler(
    guarded("connection.approve", ({ data, user }) =>
      decideAsking(depsFor(user.id), data.request, data.choice),
    ),
  );

export const readLoginFn = createServerFn({ method: "POST" })
  .validator(codeOf)
  .handler(
    guarded("connection.approve", ({ data, user }) => readLogin(depsFor(user.id), data.code)),
  );

export const decideLoginFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({ ...codeOf(input), ...choiceOf(input) }))
  .handler(
    guarded("connection.approve", ({ data, user }) =>
      decideLogin(depsFor(user.id), data.code, data.choice),
    ),
  );

export const listConnectionsFn = createServerFn({ method: "GET" }).handler(
  guarded("connection.list", ({ user }) => listConnections(platform.db, user.id, new Date())),
);

export const endConnectionFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({ id: text(fields(input).id, "field.connection", 60) }))
  .handler(
    guarded("connection.end", ({ data, user }) => endConnection(platform.db, user.id, data.id)),
  );
