import { getRequestHeaders, setResponseStatus } from "@tanstack/react-start/server";
import { APIError } from "better-auth/api";
import { authenticateApiKey, type KeyAccess, RateLimited } from "./api-auth";
import {
  type Access,
  type AccountAction,
  type Actor,
  type Authorized,
  AuthzError,
  authorize,
  authorizeInProject,
  authorizeKey,
  featureOf,
  type ProjectAction,
  requireMember,
  type WorkspaceAction,
} from "./authz";
import { type Feature, FeatureOff, requireFeature } from "./features";
import { resolveIdentity } from "./identity";
import { InputError } from "./input";
import { platform } from "./platform";
import { Refusal } from "./refusal";
import { openProject, type Project } from "./repo/projects";
import { auth } from "./request";
import { TeamError } from "./team";

type Request<Input> = { data: Input; headers: Headers };

function refusal(error: unknown): { status: number; message: string } | null {
  if (
    error instanceof AuthzError ||
    error instanceof FeatureOff ||
    error instanceof TeamError ||
    error instanceof InputError ||
    error instanceof Refusal
  ) {
    return { status: error.status, message: error.message };
  }
  if (error instanceof APIError) {
    return { status: error.statusCode, message: error.body?.message ?? error.message };
  }
  return null;
}

async function answering<Result>(run: () => Promise<Result>): Promise<Result> {
  try {
    return await run();
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    const refused = refusal(error);
    if (refused === null) {
      console.error("request failed", error.name);
      setResponseStatus(500);
      throw new Error("Something went wrong on the server. Try again.");
    }
    setResponseStatus(refused.status);
    throw new Error(refused.message);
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
      return handler({ data, headers, ...(await enterProject(action, headers, data.slug)) });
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
      const refused = error instanceof Error ? refusal(error) : null;
      if (refused !== null) {
        return new Response(refused.message, { status: refused.status });
      }
      console.error("request failed", error instanceof Error ? error.name : "unknown");
      return new Response("Something went wrong on the server. Try again.", { status: 500 });
    }
  };
}

function apiRefusal(error: unknown): Response {
  if (error instanceof RateLimited) {
    return Response.json(
      { error: error.message },
      { status: error.status, headers: { "retry-after": String(error.retryAfterSeconds) } },
    );
  }
  const refused = error instanceof Error ? refusal(error) : null;
  if (refused !== null)
    return Response.json({ error: refused.message }, { status: refused.status });
  console.error("request failed", error instanceof Error ? error.name : "unknown");
  return Response.json(
    { error: "Something went wrong on the server. Try again." },
    { status: 500 },
  );
}

export function guardedKeyRoute(
  action: ProjectAction,
  handler: (context: RouteContext & KeyAccess) => Promise<Response>,
): (context: RouteContext) => Promise<Response> {
  return async (context) => {
    try {
      requireFeature(featureOf(action), platform.env.features);
      const access = await authenticateApiKey(
        platform.db,
        context.request.headers,
        context.params.id ?? "",
        new Date(),
      );
      authorizeKey(action, access.scopes);
      return await handler({ ...context, ...access });
    } catch (error) {
      return apiRefusal(error);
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
