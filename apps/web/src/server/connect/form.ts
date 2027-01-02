import { OAuthProblem } from "./oauth-problem";

const MAX_FORM_LENGTH = 16_384;

async function readShort(request: Request): Promise<string> {
  const body = await request.text();
  if (body.length > MAX_FORM_LENGTH) {
    throw new OAuthProblem("invalid_request", "The request is too long.", 413);
  }
  return body;
}

export const readForm = async (request: Request): Promise<URLSearchParams> =>
  new URLSearchParams(await readShort(request));

export async function readDetails(request: Request): Promise<unknown> {
  const body = await readShort(request);
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}
