import type { Auth } from "./auth";

const SERVED = /^\/api\/auth\/(callback\/[a-z]+|error)$/;

export async function answerSignInReturn(
  auth: Pick<Auth, "handler">,
  request: Request,
): Promise<Response> {
  const { pathname } = new URL(request.url);
  return SERVED.test(pathname) ? auth.handler(request) : new Response(null, { status: 404 });
}
