import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { LOCALES } from "~/i18n/text";
import { companiesOf } from "../ai-vendors";
import { INVITE_TOKEN_HEADER, maySignUp } from "../auth";
import type { Access, Role } from "../authz";
import { networkOf } from "../client-network";
import type { Feature } from "../features";
import { guarded, publicFn } from "../guard";
import { resolveIdentity } from "../identity";
import { fields, oneOf, optionalText, text } from "../input";
import { runJobsSoon } from "../jobs/due";
import { localeCookie, localeOf, localeOfPerson } from "../locale";
import { type CodeAnswer, OTHER_WAYS, requestLoginCode } from "../login-code";
import { platform } from "../platform";
import { PROVIDER_IDS, type ProviderId } from "../platform/settings";
import { Refusal } from "../refusal";
import { mayAskOtherVendors } from "../repo/ai-usage";
import { type AccountEnd, deleteAccount, readAccountEnd } from "../repo/deletion";
import { listWorkspacesOf, type WorkspaceSummary } from "../repo/members";
import { listWaysIn, PASSWORD, saveLocaleOf } from "../repo/people";
import { listOpenProjects, type Project } from "../repo/projects";
import { auth, siteOrigin, team } from "../request";
import { providersOn } from "../sign-in-providers";
import { describeInvite, type InviteSummary, switchWorkspace } from "../team";

export type AppContext = {
  user: { id: string; name: string; email: string };
  workspaces: WorkspaceSummary[];
  active: { workspaceId: string; role: Role } | null;
  projects: (Project & { access: Access })[];
  features: readonly Feature[];
  statusUrl: string | null;
};

export const getAppContext = createServerFn({ method: "GET" }).handler(
  publicFn(
    "the app shell asks who is signed in so it can send visitors to the sign-in page",
    async ({ headers }): Promise<AppContext | null> => {
      const deps = { auth, db: platform.db };
      let identity = await resolveIdentity(deps, headers);
      if (identity === null) return null;
      const workspaces = await listWorkspacesOf(platform.db, identity.user.id);
      const first = workspaces[0];
      if (identity.membership === null && first !== undefined) {
        await switchWorkspace(team, headers, identity.user, first.id);
        identity = (await resolveIdentity(deps, headers)) ?? identity;
      }
      const { membership } = identity;
      const open = membership === null ? [] : await listOpenProjects(platform.db, membership);
      return {
        user: identity.user,
        features: platform.env.features,
        statusUrl: platform.env.statusUrl ?? null,
        workspaces,
        projects: open.map(({ project, access }) => ({ ...project, access })),
        active: membership && {
          workspaceId: membership.workspaceId,
          role: membership.role,
        },
      };
    },
  ),
);

export const getSiteOriginFn = createServerFn({ method: "GET" }).handler(
  guarded("connection.list", async () => siteOrigin()),
);

export type SignInOptions = {
  statusUrl: string | null;
  sendsEmail: boolean;
  openSignUp: boolean;
  providers: ProviderId[];
};

const signInOptions = (): SignInOptions => ({
  statusUrl: platform.env.statusUrl ?? null,
  sendsEmail: platform.mailer !== null,
  openSignUp: platform.env.signupMode === "open",
  providers: providersOn(platform.env.providers),
});

export const getSignInOptions = createServerFn({ method: "GET" }).handler(
  publicFn("the sign-in pages show the ways in that this server has", async () => signInOptions()),
);

export const requestCode = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const body = fields(input);
    return {
      email: text(body.email, "field.email"),
      name: optionalText(body.name, "field.name", 80),
    };
  })
  .handler(
    publicFn(
      "visitors ask for a sign-in code by email; the answer is the same for every address",
      async ({ data, headers }) => {
        const { db, mailer, afterResponse, env } = platform;
        return requestLoginCode(
          {
            db,
            mailer,
            afterResponse,
            maySignUp: (email) =>
              maySignUp({ db, settings: env }, { email, proven: true, inviteToken: null }),
          },
          {
            ...data,
            network: networkOf(headers, env.clientAddressHeader),
            locale: localeOf(headers),
          },
          new Date(),
        );
      },
    ),
  );

export const signInWithCode = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const body = fields(input);
    return {
      request: text(body.request, "field.code"),
      code: text(body.code, "field.code", 40),
      otherWays:
        body.otherWays === undefined
          ? undefined
          : oneOf(body.otherWays, OTHER_WAYS, "field.otherWays"),
    };
  })
  .handler(
    publicFn(
      "visitors sign in with the code from the email",
      ({ data, headers }): Promise<CodeAnswer> => auth.api.signInWithCode({ body: data, headers }),
    ),
  );

const localPath = (value: unknown) => {
  const path = optionalText(value, "field.nextPage", 400) ?? "/";
  return /^\/(?![\\/])/.test(path) ? path : "/";
};

export const startProvider = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const body = fields(input);
    return {
      provider: oneOf(body.provider, PROVIDER_IDS, "field.provider"),
      next: localPath(body.next),
    };
  })
  .handler(
    publicFn("visitors leave for Google or GitHub to sign in there", async ({ data, headers }) => {
      const { url } = await auth.api.signInSocial({
        body: {
          provider: data.provider,
          callbackURL: data.next,
          errorCallbackURL: `/sign-in?next=${encodeURIComponent(data.next)}`,
          disableRedirect: true,
        },
        headers,
      });
      return { url: url ?? null };
    }),
  );

export const signIn = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const body = fields(input);
    return {
      email: text(body.email, "field.email"),
      password: text(body.password, "field.password"),
    };
  })
  .handler(
    publicFn("visitors sign in with email and password", async ({ data, headers }) => {
      await auth.api.signInEmail({ body: data, headers });
    }),
  );

export const signUp = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const body = fields(input);
    return {
      name: text(body.name, "field.name", 80),
      email: text(body.email, "field.email"),
      password: text(body.password, "field.password"),
      inviteToken:
        body.inviteToken === undefined ? null : text(body.inviteToken, "field.inviteLink"),
    };
  })
  .handler(
    publicFn(
      "visitors create an account; the sign-up rule in auth.ts decides who may",
      async ({ data, headers }) => {
        const withInvite = new Headers(headers);
        withInvite.delete(INVITE_TOKEN_HEADER);
        if (data.inviteToken !== null) withInvite.set(INVITE_TOKEN_HEADER, data.inviteToken);
        await auth.api.signUpEmail({
          body: { name: data.name.trim(), email: data.email.trim(), password: data.password },
          headers: withInvite,
        });
      },
    ),
  );

export const signOut = createServerFn({ method: "POST" }).handler(
  guarded("account.signOut", async ({ headers }) => {
    await auth.api.signOut({ headers });
  }),
);

export const getAccountEndFn = createServerFn({ method: "GET" }).handler(
  guarded(
    "account.delete",
    ({ user }): Promise<AccountEnd> => readAccountEnd(platform.db, user.id),
  ),
);

export type AccountWays = {
  password: boolean;
  providers: { id: ProviderId; connected: boolean }[];
  sendsEmail: boolean;
};

export const getWaysInFn = createServerFn({ method: "GET" }).handler(
  guarded("account.update", async ({ user }): Promise<AccountWays> => {
    const ways = (await listWaysIn(platform.db, user.id)).map(({ providerId }) => providerId);
    const { providers, sendsEmail } = signInOptions();
    return {
      password: ways.includes(PASSWORD),
      providers: providers.map((id) => ({ id, connected: ways.includes(id) })),
      sendsEmail,
    };
  }),
);

const readProvider = (input: unknown) => ({
  provider: oneOf(fields(input).provider, PROVIDER_IDS, "field.provider"),
});

export const connectProviderFn = createServerFn({ method: "POST" })
  .validator(readProvider)
  .handler(
    guarded("account.update", async ({ data, headers }) => {
      const { url } = await auth.api.linkSocialAccount({
        body: {
          provider: data.provider,
          callbackURL: "/account",
          errorCallbackURL: "/account",
          disableRedirect: true,
        },
        headers,
      });
      return { url };
    }),
  );

export const disconnectProviderFn = createServerFn({ method: "POST" })
  .validator(readProvider)
  .handler(
    guarded("account.update", async ({ data, headers, user }) => {
      const ways = await listWaysIn(platform.db, user.id);
      const gone = ways.find(({ providerId }) => providerId === data.provider);
      if (gone === undefined) return;
      const usable = new Set<string>([PASSWORD, ...signInOptions().providers]);
      const keepsOne = ways.some(
        ({ providerId }) => providerId !== data.provider && usable.has(providerId),
      );
      if (!keepsOne && platform.mailer === null) throw new Refusal(409, "refusal.lastWayIn");
      await auth.api.unlinkAccount({ body: gone, headers });
    }),
  );

export const renameAccountFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({ name: text(fields(input).name, "field.name", 80).trim() }))
  .handler(
    guarded("account.update", async ({ data, headers }) => {
      await auth.api.updateUser({ body: { name: data.name }, headers });
    }),
  );

const RECENT_MS = 15 * 60_000;

export const deleteAccountFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({ proof: text(fields(input).proof, "field.proof") }))
  .handler(
    guarded("account.delete", async ({ data, headers, user }) => {
      const ways = await listWaysIn(platform.db, user.id);
      if (ways.some(({ providerId }) => providerId === PASSWORD)) {
        await auth.api.verifyPassword({ body: { password: data.proof }, headers });
      } else {
        const signedInAt = (await auth.api.getSession({ headers }))?.session.createdAt.getTime();
        if ((signedInAt ?? 0) < Date.now() - RECENT_MS) {
          throw new Refusal(403, "refusal.signInAgain");
        }
        if (data.proof.trim().toLowerCase() !== user.email.toLowerCase()) {
          throw new Refusal(400, "refusal.typeEmail", { email: user.email });
        }
      }
      await deleteAccount(platform.db, user.id, new Date());
      runJobsSoon();
    }),
  );

export const requestPasswordReset = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({ email: text(fields(input).email, "field.email") }))
  .handler(
    publicFn(
      "a visitor who forgot their password asks for a reset link",
      async ({ data, headers }) => {
        await auth.api.requestPasswordReset({ body: { email: data.email.trim() }, headers });
      },
    ),
  );

export const resetPassword = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const body = fields(input);
    return {
      token: text(body.token, "field.resetLink"),
      newPassword: text(body.newPassword, "field.password"),
    };
  })
  .handler(
    publicFn("the reset link from the email sets a new password", async ({ data, headers }) => {
      await auth.api.resetPassword({ body: data, headers });
    }),
  );

export type InvitePage = {
  invite: InviteSummary | null;
  signedInEmail: string | null;
  aiDraft: boolean;
  otherCompanies: string[];
  options: SignInOptions;
};

export const getInvite = createServerFn({ method: "GET" })
  .validator((input: unknown) => ({ token: text(fields(input).token, "field.inviteLink") }))
  .handler(
    publicFn(
      "the invite page shows the invitation before the visitor has an account",
      async ({ data, headers }): Promise<InvitePage> => {
        const identity = await resolveIdentity({ auth, db: platform.db }, headers);
        const invite = await describeInvite(team, data.token, new Date());
        const { secondReaders } = platform.env.ai;
        const asksOthers =
          secondReaders.length > 0 &&
          invite !== null &&
          (await mayAskOtherVendors(platform.db, invite.workspaceId));
        return {
          invite,
          otherCompanies: asksOthers ? companiesOf(secondReaders) : [],
          signedInEmail: identity?.user.email ?? null,
          aiDraft: platform.env.ai.apiKey !== undefined,
          options: signInOptions(),
        };
      },
    ),
  );

export const getLocale = createServerFn({ method: "GET" }).handler(
  publicFn(
    "every page is written in the language of the visitor, who may not be signed in",
    async ({ headers }) => localeOf(headers),
  ),
);

export const chooseLocale = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({
    locale: oneOf(fields(input).locale, LOCALES, "field.interfaceLanguage"),
  }))
  .handler(
    publicFn(
      "visitors choose the language of the pages before they sign in",
      async ({ data, headers }) => {
        const identity = await resolveIdentity({ auth, db: platform.db }, headers);
        const cookie = identity === null ? data.locale : localeOfPerson(data.locale);
        setResponseHeader("set-cookie", localeCookie(cookie));
        if (identity !== null) await saveLocaleOf(platform.db, identity.user.id, data.locale);
      },
    ),
  );
