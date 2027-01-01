export type OAuthError =
  | "invalid_request"
  | "invalid_client"
  | "invalid_client_metadata"
  | "invalid_redirect_uri"
  | "invalid_grant"
  | "invalid_target"
  | "unsupported_grant_type"
  | "temporarily_unavailable";

export class OAuthProblem extends Error {
  readonly error: OAuthError;
  readonly status: 400 | 401 | 413 | 429;

  constructor(error: OAuthError, message: string, status: 400 | 401 | 413 | 429 = 400) {
    super(message);
    this.name = "OAuthProblem";
    this.error = error;
    this.status = status;
  }
}

const NEVER_STORED = { "cache-control": "no-store", pragma: "no-cache" };

export const oauthAnswer = (body: object, status = 200): Response =>
  Response.json(body, { status, headers: NEVER_STORED });

export async function answeringOAuth(run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof OAuthProblem) {
      const response = oauthAnswer(
        { error: error.error, error_description: error.message },
        error.status,
      );
      if (error.status === 401) response.headers.set("www-authenticate", 'Basic realm="tessera"');
      if (error.status === 429) response.headers.set("retry-after", "60");
      return response;
    }
    console.error("request failed", error instanceof Error ? error.name : "unknown");
    return oauthAnswer({ error: "server_error" }, 500);
  }
}
