import { createTestDb } from "tessera:test-db";
import { createAuth, INVITE_TOKEN_HEADER } from "../src/server/auth";
import type { Mail } from "../src/server/platform";
import type { Settings } from "../src/server/platform/settings";
import type { TeamDeps } from "../src/server/team";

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
    signupAllowlist: [],
    mailFrom: "tessera@tessera.test",
    ai: {
      apiKey: undefined,
      baseUrl: undefined,
      model: "claude-sonnet-5-6",
      monthlyTileLimit: null,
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
