import { KEY_SCOPES, type KeyScope } from "../authz";
import type { ReadOutbound } from "../outbound";
import type { Db } from "../platform";
import { countAttempts } from "../repo/attempts";
import {
  type Client,
  dropConnection,
  findClient,
  findToken,
  type HeldToken,
  LIFETIMES_MS,
  saveClient,
  saveRequest,
  spendForTokens,
} from "../repo/connections";
import { hashToken, randomToken, sameInConstantTime } from "../secret-token";
import { recordOf, redirectsOf, shownName } from "./client-details";
import { isDocumentAddress, readClientDocument } from "./client-document";
import { OAuthProblem } from "./oauth-problem";
import type { AskProblem } from "./problems";
import { isRegistered } from "./redirect-address";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const STATE_LENGTH = 2000;
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;
const WAYS_TO_SIGN_IN = ["none", "client_secret_basic", "client_secret_post"] as const;

export type OAuthDeps = {
  db: Db;
  origin: string;
  readPage: ReadOutbound;
  network: string | null;
  now: Date;
};

export const agentAddress = (origin: string) => `${origin}/mcp`;

export const describeResource = (origin: string, resource: string) => ({
  resource,
  resource_name: "Tessera",
  authorization_servers: [origin],
  scopes_supported: KEY_SCOPES,
  bearer_methods_supported: ["header"],
});

export const describeServer = (origin: string) => ({
  issuer: origin,
  authorization_endpoint: `${origin}/oauth/authorize`,
  token_endpoint: `${origin}/oauth/token`,
  registration_endpoint: `${origin}/oauth/register`,
  revocation_endpoint: `${origin}/oauth/revoke`,
  scopes_supported: KEY_SCOPES,
  response_types_supported: ["code"],
  response_modes_supported: ["query"],
  grant_types_supported: ["authorization_code", "refresh_token"],
  token_endpoint_auth_methods_supported: WAYS_TO_SIGN_IN,
  revocation_endpoint_auth_methods_supported: WAYS_TO_SIGN_IN,
  code_challenge_methods_supported: ["S256"],
  client_id_metadata_document_supported: true,
  authorization_response_iss_parameter_supported: true,
});

async function limited({ db, network, now }: OAuthDeps, name: string, most: number) {
  const everywhere = { key: `${name}|all`, most: most * 20, windowMs: HOUR_MS };
  const here = { key: `${name}|${network}`, most, windowMs: HOUR_MS };
  if (!(await countAttempts(db, network === null ? [everywhere] : [here, everywhere], now))) {
    throw new OAuthProblem("temporarily_unavailable", "Too many requests. Try again later.", 429);
  }
}

export async function registerClient(deps: OAuthDeps, body: unknown): Promise<object> {
  await limited(deps, "register-app", 30);
  const given = recordOf(body);
  if (given === null) {
    throw new OAuthProblem("invalid_client_metadata", "Send the details of the app as JSON.");
  }
  const way = given.token_endpoint_auth_method ?? "client_secret_basic";
  const chosen = WAYS_TO_SIGN_IN.find((known) => known === way);
  if (chosen === undefined) {
    throw new OAuthProblem(
      "invalid_client_metadata",
      `token_endpoint_auth_method must be one of ${WAYS_TO_SIGN_IN.join(", ")}.`,
    );
  }
  const secret = chosen === "none" ? null : randomToken();
  const client: Client = {
    id: crypto.randomUUID(),
    kind: "registered",
    name: shownName(given.client_name, "App"),
    redirectUris: redirectsOf(given.redirect_uris),
    secretHash: secret === null ? null : await hashToken(secret),
    checkedAt: deps.now,
  };
  await saveClient(deps.db, client, deps.now);
  return {
    client_id: client.id,
    client_id_issued_at: Math.floor(deps.now.getTime() / 1000),
    client_name: client.name,
    redirect_uris: client.redirectUris,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: chosen,
    ...(secret === null ? {} : { client_secret: secret, client_secret_expires_at: 0 }),
  };
}

async function clientNamed(deps: OAuthDeps, clientId: string): Promise<Client | null> {
  const known = await findClient(deps.db, clientId);
  if (!isDocumentAddress(clientId)) return known;
  if (known !== null && deps.now.getTime() - known.checkedAt.getTime() < DAY_MS) return known;
  await limited(deps, "read-app", 60);
  const client = await readClientDocument(deps.readPage, clientId, deps.now);
  await saveClient(deps.db, client, deps.now);
  return client;
}

function scopesAsked(scope: string | null): KeyScope[] {
  const asked = (scope ?? "").split(" ");
  const known = KEY_SCOPES.filter((entry) => asked.includes(entry));
  return known.length === 0 ? [...KEY_SCOPES] : known;
}

const isThisServer = (origin: string, resource: string) =>
  [origin, `${origin}/`, agentAddress(origin)].includes(resource);

export type Asked = { request: string } | { problem: AskProblem };

export async function askToConnect(deps: OAuthDeps, query: URLSearchParams): Promise<Asked> {
  const repeated = new Set(query.keys()).size !== query.size;
  const clientId = query.get("client_id") ?? "";
  if (repeated || clientId === "") return { problem: "request" };
  let client: Client | null;
  try {
    client = await clientNamed(deps, clientId);
  } catch (error) {
    if (!(error instanceof OAuthProblem)) throw error;
    return { problem: error.status === 429 ? "busy" : "app" };
  }
  if (client === null) return { problem: "app" };
  const [only, ...others] = client.redirectUris;
  const redirectUri = query.get("redirect_uri") ?? (others.length === 0 ? only : undefined);
  if (redirectUri === undefined || !isRegistered(redirectUri, client.redirectUris)) {
    return { problem: "address" };
  }
  const codeChallenge = query.get("code_challenge") ?? "";
  const state = query.get("state");
  if (
    query.get("response_type") !== "code" ||
    query.get("code_challenge_method") !== "S256" ||
    !CHALLENGE.test(codeChallenge) ||
    (state?.length ?? 0) > STATE_LENGTH
  ) {
    return { problem: "request" };
  }
  const resource = query.get("resource");
  if (resource !== null && !isThisServer(deps.origin, resource)) return { problem: "server" };
  try {
    await limited(deps, "ask-to-connect", 120);
  } catch (error) {
    if (!(error instanceof OAuthProblem)) throw error;
    return { problem: "busy" };
  }
  const scopes = scopesAsked(query.get("scope"));
  const request = { clientId: client.id, redirectUri, scopes, state, codeChallenge };
  const { id } = await saveRequest(deps.db, request, deps.now);
  return { request: id };
}

const unescaped = (part: string) => {
  try {
    return decodeURIComponent(part.replaceAll("+", " "));
  } catch {
    return "";
  }
};

function signInOf(headers: Headers, form: URLSearchParams): { id: string; secret: string | null } {
  const basic = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(headers.get("authorization") ?? "")?.[1];
  if (basic === undefined) {
    return { id: form.get("client_id") ?? "", secret: form.get("client_secret") };
  }
  let given = "";
  try {
    given = atob(basic);
  } catch {
    given = "";
  }
  const at = given.indexOf(":");
  const id = unescaped(given.slice(0, Math.max(at, 0)));
  if (form.has("client_id") && form.get("client_id") !== id) {
    throw new OAuthProblem("invalid_request", "client_id does not match the Authorization header.");
  }
  return { id, secret: unescaped(given.slice(at + 1)) };
}

async function requireClient(
  deps: OAuthDeps,
  headers: Headers,
  form: URLSearchParams,
): Promise<Client> {
  const { id, secret } = signInOf(headers, form);
  const client = id === "" ? null : await findClient(deps.db, id);
  const proven =
    client !== null &&
    (client.secretHash === null ||
      (secret !== null && sameInConstantTime(client.secretHash, await hashToken(secret))));
  if (!proven) throw new OAuthProblem("invalid_client", "The app is not known here.", 401);
  return client;
}

const notAccepted = (why: string) => new OAuthProblem("invalid_grant", why);

const proves = async (verifier: string | null, { codeChallenge }: HeldToken) =>
  verifier !== null &&
  VERIFIER.test(verifier) &&
  codeChallenge !== null &&
  sameInConstantTime(await hashToken(verifier), codeChallenge);

async function heldByClient(
  { db, now }: OAuthDeps,
  client: Client,
  token: string | null,
  kind: "code" | "refresh",
): Promise<HeldToken> {
  const held = token === null ? null : await findToken(db, token, [kind]);
  if (held === null || held.clientId !== client.id || held.expiresAt <= now) {
    throw notAccepted("It is not known, has expired or belongs to another app.");
  }
  return held;
}

async function tokensFor(deps: OAuthDeps, held: HeldToken): Promise<object> {
  const pair = await spendForTokens(deps.db, held, deps.now);
  if (pair === null) {
    await dropConnection(deps.db, held.connectionId);
    throw notAccepted("It was used before, so the connection was ended. Connect again.");
  }
  return {
    access_token: pair.access,
    token_type: "Bearer",
    expires_in: LIFETIMES_MS.access / 1000,
    refresh_token: pair.refresh,
    scope: held.scopes.join(" "),
  };
}

export async function exchangeForTokens(
  deps: OAuthDeps,
  headers: Headers,
  form: URLSearchParams,
): Promise<object> {
  if (new Set(form.keys()).size !== form.size) {
    throw new OAuthProblem("invalid_request", "A parameter is given twice.");
  }
  const client = await requireClient(deps, headers, form);
  const resource = form.get("resource");
  if (resource !== null && !isThisServer(deps.origin, resource)) {
    throw new OAuthProblem("invalid_target", `The resource here is ${agentAddress(deps.origin)}.`);
  }
  switch (form.get("grant_type")) {
    case "authorization_code": {
      const held = await heldByClient(deps, client, form.get("code"), "code");
      const redirectUri = form.get("redirect_uri");
      if (redirectUri !== null && redirectUri !== held.redirectUri) {
        throw notAccepted("redirect_uri is not the one of the request.");
      }
      if (!(await proves(form.get("code_verifier"), held))) {
        throw notAccepted("code_verifier does not fit the code_challenge of the request.");
      }
      return tokensFor(deps, held);
    }
    case "refresh_token":
      return tokensFor(
        deps,
        await heldByClient(deps, client, form.get("refresh_token"), "refresh"),
      );
    default:
      throw new OAuthProblem(
        "unsupported_grant_type",
        "grant_type must be authorization_code or refresh_token.",
      );
  }
}

export async function revokeToken(
  deps: OAuthDeps,
  headers: Headers,
  form: URLSearchParams,
): Promise<void> {
  const client = await requireClient(deps, headers, form);
  const held = await findToken(deps.db, form.get("token") ?? "", ["access", "refresh"]);
  if (held !== null && held.clientId === client.id)
    await dropConnection(deps.db, held.connectionId);
}
