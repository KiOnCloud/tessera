import { getRequestHeaders, setResponseStatus } from "@tanstack/react-start/server";
import { APIError } from "better-auth/api";
import { isTextKey, type Locale, textIn } from "~/i18n/text";
import {
  type Caller,
  countCaller,
  identifyCaller,
  openSeat,
  RateLimited,
  type Seat,
} from "./api-auth";
import {
  type Access,
  type AccountAction,
  type Actor,
  type Authorized,
  authorize,
  authorizeInProject,
  authorizeKey,
  featureOf,
  KEY_SCOPES,
  type ProjectAction,
  requireMember,
  type WorkspaceAction,
} from "./authz";
import { type Feature, requireFeature } from "./features";
import { resolveIdentity } from "./identity";
import { publishSoon, runJobsSoon } from "./jobs/due";
import { localeOf } from "./locale";
import { messagesIn, unreadable } from "./mcp/protocol";
import { platform } from "./platform";
import { type AddressedPublication, openAtAddress } from "./repo/on-page";
import { openProject, type Project } from "./repo/projects";
import { auth, siteOrigin } from "./request";
import { ShownError } from "./shown-error";

type Request<Input> = { data: Input; headers: Headers };

type Refused = { status: number; messageIn: (locale: Locale) => string };

const UNEXPECTED = "refusal.unexpected";

export function refusal(error: unknown): Refused | null {
  if (error instanceof ShownError) {
    return { status: error.status, messageIn: (locale) => error.messageIn(locale) };
  }
  if (error instanceof APIError) {
    const message = error.body?.message ?? error.message;
    const key = `authError.${error.body?.code ?? ""}`;
    return {
      status: error.statusCode,
      messageIn: (locale) => (locale !== "en" && isTextKey(key) ? textIn(locale)(key) : message),
    };
  }
  return null;
}

async function answering<Result>(run: () => Promise<Result>): Promise<Result> {
  try {
    return await run();
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    const locale = localeOf(getRequestHeaders());
    const refused = refusal(error);
    if (refused === null) {
      console.error("request failed", error.name);
      setResponseStatus(500);
      throw new Error(textIn(locale)(UNEXPECTED));
    }
    setResponseStatus(refused.status);
    throw new Error(refused.messageIn(locale));
  }
}

export async function answeringInput<Result>(run: () => Promise<Result>): Promise<Result> {
  try {
    return await run();
  } catch (error) {
    if (!(error instanceof ShownError)) throw error;
    setResponseStatus(error.status);
    throw new Error(error.messageIn(localeOf(getRequestHeaders())));
  }
}

export function guarded<A extends AccountAction | WorkspaceAction, Input, Result>(
  action: A,
  handler: (request: Request<Input> & Authorized<A>) => Promise<Result>,
): (context: { data: Input }) => Promise<Result> {
  return ({ data }) =>
    answering(async () => {
      requireFeature(featureOf(action), platform.env.features);
      const headers = getRequestHeaders();
      const identity = await resolveIdentity({ auth, db: platform.db }, headers);
      return handler({ data, headers, ...authorize(action, identity) });
    });
}

const ANNOUNCED: ReadonlySet<ProjectAction> = new Set<ProjectAction>([
  "key.create",
  "key.update",
  "key.delete",
  "key.bulk",
  "key.restore",
  "translation.save",
  "translation.approve",
  "translation.draft",
  "translation.bulk",
  "operation.undo",
  "file.import",
  "comment.write",
  "publication.publish",
  "publication.update",
]);

const UNPUBLISHED: ReadonlySet<ProjectAction> = new Set<ProjectAction>([
  "comment.write",
  "publication.publish",
  "publication.update",
]);

const PUBLISHED: ReadonlySet<ProjectAction> = new Set<ProjectAction>([
  ...[...ANNOUNCED].filter((action) => !UNPUBLISHED.has(action)),
  "project.update",
]);

export function announceChange(action: ProjectAction, target: Project): void {
  if (ANNOUNCED.has(action)) runJobsSoon();
  if (PUBLISHED.has(action)) publishSoon(target);
}

async function announcing<Result>(
  action: ProjectAction,
  target: Project,
  run: () => Promise<Result>,
): Promise<Result> {
  const result = await run();
  announceChange(action, target);
  return result;
}

export type ProjectActor = Actor & { project: Project; access: Access };

async function enterProject(
  action: ProjectAction,
  headers: Headers,
  slug: string,
): Promise<ProjectActor> {
  requireFeature(featureOf(action), platform.env.features);
  const actor = requireMember(await resolveIdentity({ auth, db: platform.db }, headers));
  const opened = await openProject(platform.db, actor.membership, slug);
  authorizeInProject(action, actor.membership.role, opened.access);
  return { ...actor, ...opened };
}

export function guardedProject<Input extends { slug: string }, Result>(
  action: ProjectAction,
  handler: (request: Request<Input> & ProjectActor) => Promise<Result>,
): (context: { data: Input }) => Promise<Result> {
  return ({ data }) =>
    answering(async () => {
      const headers = getRequestHeaders();
      const actor = await enterProject(action, headers, data.slug);
      return announcing(action, actor.project, () => handler({ data, headers, ...actor }));
    });
}

export function guardedAddress<Input extends { address: string }, Result>(
  action: ProjectAction,
  handler: (
    request: Request<Input> & ProjectActor & { publication: AddressedPublication },
  ) => Promise<Result>,
): (context: { data: Input }) => Promise<Result> {
  return ({ data }) =>
    answering(async () => {
      requireFeature(featureOf(action), platform.env.features);
      const headers = getRequestHeaders();
      const identity = await resolveIdentity({ auth, db: platform.db }, headers);
      const { user } = authorize("project.list", identity);
      const opened = await openAtAddress(platform.db, user.id, data.address);
      authorizeInProject(action, opened.membership.role, opened.access);
      return announcing(action, opened.project, () => handler({ data, headers, user, ...opened }));
    });
}

export function publicFn<Input, Result>(
  _reason: string,
  handler: (request: Request<Input>) => Promise<Result>,
  feature?: Feature,
): (context: { data: Input }) => Promise<Result> {
  return ({ data }) =>
    answering(async () => {
      requireFeature(feature, platform.env.features);
      return handler({ data, headers: getRequestHeaders() });
    });
}

type RouteContext = { request: globalThis.Request; params: Record<string, string> };

export function guardedProjectRoute(
  action: ProjectAction,
  handler: (context: RouteContext & ProjectActor) => Promise<Response>,
): (context: RouteContext) => Promise<Response> {
  return async (context) => {
    try {
      const actor = await enterProject(action, context.request.headers, context.params.slug ?? "");
      return await handler({ ...context, ...actor });
    } catch (error) {
      const locale = localeOf(context.request.headers);
      const refused = refusal(error);
      if (refused !== null) {
        return new Response(refused.messageIn(locale), { status: refused.status });
      }
      console.error("request failed", error instanceof Error ? error.name : "unknown");
      return new Response(textIn(locale)(UNEXPECTED), { status: 500 });
    }
  };
}

export function apiRefusal(error: unknown): Response {
  if (error instanceof RateLimited) {
    return Response.json(
      { error: error.message },
      { status: error.status, headers: { "retry-after": String(error.retryAfterSeconds) } },
    );
  }
  const refused = refusal(error);
  if (refused !== null)
    return Response.json({ error: refused.messageIn("en") }, { status: refused.status });
  console.error("request failed", error instanceof Error ? error.name : "unknown");
  return Response.json({ error: textIn("en")(UNEXPECTED) }, { status: 500 });
}

export async function answeringApi(run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (error) {
    return apiRefusal(error);
  }
}

export function guardedKeyRoute(
  action: ProjectAction,
  handler: (context: RouteContext & Seat) => Promise<Response>,
): (context: RouteContext) => Promise<Response> {
  return async (context) => {
    try {
      requireFeature(featureOf(action), platform.env.features);
      const seat = await openSeat(
        platform.db,
        context.request.headers,
        context.params.id ?? "",
        action,
        new Date(),
      );
      return await announcing(action, seat.project, () => handler({ ...context, ...seat }));
    } catch (error) {
      return apiRefusal(error);
    }
  };
}

export function guardedCallerRoute(
  action: AccountAction,
  handler: (context: RouteContext & { caller: Caller; now: Date }) => Promise<Response>,
): (context: RouteContext) => Promise<Response> {
  return async (context) => {
    try {
      requireFeature(featureOf(action), platform.env.features);
      const now = new Date();
      const caller = await identifyCaller(platform.db, context.request.headers, now);
      await countCaller(platform.db, caller, now);
      authorizeKey(action, caller.scopes);
      return await handler({ ...context, caller, now });
    } catch (error) {
      return apiRefusal(error);
    }
  };
}

function refusedAgent(error: unknown, presented: boolean): Response {
  const response = apiRefusal(error);
  if (response.status !== 401) return response;
  const details = [
    ...(presented ? ['error="invalid_token"'] : []),
    `resource_metadata="${siteOrigin()}/.well-known/oauth-protected-resource/mcp"`,
    `scope="${KEY_SCOPES.join(" ")}"`,
  ];
  response.headers.set("www-authenticate", `Bearer ${details.join(", ")}`);
  return response;
}

export function guardedAgentRoute(
  handler: (context: RouteContext & { caller: Caller; body: unknown }) => Promise<Response>,
): (context: RouteContext) => Promise<Response> {
  return async (context) => {
    const { headers } = context.request;
    const from = headers.get("origin");
    if (from !== null && from !== siteOrigin()) {
      return Response.json({ error: "Requests from other websites are refused." }, { status: 403 });
    }
    try {
      const now = new Date();
      const caller = await identifyCaller(platform.db, headers, now, "agent");
      await countCaller(platform.db, caller, now);
      const body: unknown = await context.request.json().catch(() => undefined);
      if (body === undefined) return unreadable();
      for (let others = messagesIn(body); others > 1; others--) {
        await countCaller(platform.db, caller, now);
      }
      return await handler({ ...context, caller, body });
    } catch (error) {
      return refusedAgent(error, headers.has("authorization"));
    }
  };
}

export function publicRoute(
  _reason: string,
  handler: (context: RouteContext) => Promise<Response>,
  feature?: Feature,
): (context: RouteContext) => Promise<Response> {
  return async (context) => {
    if (feature !== undefined && !platform.env.features.includes(feature)) {
      return new Response("Not found", { status: 404 });
    }
    return handler(context);
  };
}
