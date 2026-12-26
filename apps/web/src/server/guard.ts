import { getRequestHeaders, setResponseStatus } from "@tanstack/react-start/server";
import { APIError } from "better-auth/api";
import { type Action, type Authorized, AuthzError, authorize } from "./authz";
import { resolveIdentity } from "./identity";
import { InputError } from "./input";
import { platform } from "./platform";
import { Refusal } from "./refusal";
import { auth } from "./request";
import { TeamError } from "./team";

type Request<Input> = { data: Input; headers: Headers };

function refusal(error: unknown): { status: number; message: string } | null {
  if (
    error instanceof AuthzError ||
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

export function guarded<A extends Action, Input, Result>(
  action: A,
  handler: (request: Request<Input> & Authorized<A>) => Promise<Result>,
): (context: { data: Input }) => Promise<Result> {
  return ({ data }) =>
    answering(async () => {
      const headers = getRequestHeaders();
      const identity = await resolveIdentity({ auth, db: platform.db }, headers);
      return handler({ data, headers, ...authorize(action, identity) });
    });
}

export function publicFn<Input, Result>(
  _reason: string,
  handler: (request: Request<Input>) => Promise<Result>,
): (context: { data: Input }) => Promise<Result> {
  return ({ data }) => answering(() => handler({ data, headers: getRequestHeaders() }));
}

export function publicRoute(
  _reason: string,
  handler: (context: { request: globalThis.Request }) => Promise<Response>,
): (context: { request: globalThis.Request }) => Promise<Response> {
  return handler;
}
