import { createTestDb } from "tessera:test-db";
import { vi } from "vitest";
import { createAuth, INVITE_TOKEN_HEADER, maySignUp } from "../src/server/auth";
import { requestLoginCode } from "../src/server/login-code";
import type { Mail } from "../src/server/platform";
import type { Settings } from "../src/server/platform/settings";
import type { TeamDeps } from "../src/server/team";
import { answerAsProvider, type ProviderPerson } from "./stand-in-providers";

type AskedCode = { name?: string | null; network?: string | null; at?: Date };

const password = "correct horse battery";

export async function createTeamHarness(overrides: Partial<Settings> = {}, withMailer = true) {
  const db = await createTestDb();
  const sent: Mail[] = [];
  const background: Promise<unknown>[] = [];
  const mailer = withMailer
    ? {
        send: async (mail: Mail) => {
          sent.push(mail);
        },
      }
    : null;
  const afterResponse = (task: Promise<unknown>) => {
    background.push(task);
  };
  const settings: Settings = {
    authSecret: "integration-test-secret-not-used-anywhere-else",
    appUrl: "http://tessera.test",
    signupMode: "invite",
    features: [],
    providers: { clients: {}, standInUrl: undefined },
    clientAddressHeader: undefined,
    signupAllowlist: [],
    webhookPrivateHosts: [],
    mailFrom: "tessera@tessera.test",
    guideMailFrom: undefined,
    siteLinks: [],
    statusUrl: undefined,
    summaryTo: undefined,
    billing: null,
    ai: {
      apiKey: undefined,
      baseUrl: undefined,
      model: "claude-sonnet-5-6",
      monthlyTileLimit: null,
      secondReaders: [],
    },
    ...overrides,
  };
  const auth = createAuth({
    db,
    settings,
    mailer,
    afterResponse,
    resetPasswordUrl: (token) => `http://tessera.test/reset-password/${token}`,
  });
  const deps: TeamDeps = {
    db,
    auth,
    mailer,
    afterResponse,
    inviteUrl: (token) => `http://tessera.test/invite/${token}`,
  };

  const visitProvider = async (
    provider: "google" | "github",
    person: ProviderPerson | null,
    { headers = new Headers(), link = false }: { headers?: Headers; link?: boolean } = {},
  ) => {
    const body = { provider, callbackURL: "/next", errorCallbackURL: "/failed" };
    const left = link
      ? await auth.api.linkSocialAccount({ body, headers, returnHeaders: true })
      : await auth.api.signInSocial({ body, headers, returnHeaders: true });
    const leaving = new URL(left.response.url ?? "");
    const state = leaving.searchParams.get("state") ?? "";
    const carried = [headers.get("cookie"), sessionHeaders(left.headers).get("cookie")]
      .filter((cookie) => cookie !== null && cookie !== "")
      .join("; ");
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      const { status, body: answer } = answerAsProvider(
        new URL(request.url).pathname,
        request.headers.get("authorization"),
        person,
      );
      return Response.json(answer, { status });
    });
    const back = await auth.handler(
      new Request(`http://tessera.test/api/auth/callback/${provider}?code=abc&state=${state}`, {
        headers: { cookie: carried },
      }),
    );
    vi.unstubAllGlobals();
    return {
      leaving,
      location: back.headers.get("location") ?? "",
      headers: sessionHeaders(back.headers),
    };
  };

  const codeDeps = {
    db,
    mailer,
    afterResponse,
    maySignUp: (email: string) =>
      maySignUp({ db, settings }, { email, proven: true, inviteToken: null }),
  };
  const askCode = async (
    email: string,
    { name = null, network = null, at = new Date() }: AskedCode = {},
  ) => {
    const before = sent.length;
    const asked = { email, name, network, locale: "en" } as const;
    const { request } = await requestLoginCode(codeDeps, asked, at);
    await Promise.all(background);
    const mail = sent[before];
    return { request, mail, code: /\d{6}/.exec(mail?.text ?? "")?.[0] ?? null };
  };

  const sessionHeaders = (responseHeaders: Headers) => {
    const cookie = responseHeaders
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    return new Headers({ cookie });
  };

  return {
    db,
    auth,
    deps,
    sent,
    password,
    visitProvider,
    askCode,
    enterCode: async (request: string, code: string | null, otherWays?: "keep" | "end") => {
      const { headers, response } = await auth.api.signInWithCode({
        body: { request, code: code ?? "", otherWays },
        returnHeaders: true,
      });
      return { answer: response, headers: sessionHeaders(headers) };
    },
    settled: () => Promise.all(background),
    tokenOf: (link: string) => link.slice(link.lastIndexOf("/") + 1),
    signUp: async (email: string, inviteToken?: string) => {
      const requestHeaders = new Headers();
      if (inviteToken !== undefined) requestHeaders.set(INVITE_TOKEN_HEADER, inviteToken);
      const { headers } = await auth.api.signUpEmail({
        body: { name: email.split("@")[0] ?? email, email, password },
        headers: requestHeaders,
        returnHeaders: true,
      });
      return sessionHeaders(headers);
    },
    signIn: async (email: string, withPassword = password) => {
      const { headers } = await auth.api.signInEmail({
        body: { email, password: withPassword },
        returnHeaders: true,
      });
      return sessionHeaders(headers);
    },
  };
}
