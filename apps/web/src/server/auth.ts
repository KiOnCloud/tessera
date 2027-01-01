import { type BetterAuthPlugin, betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { organization } from "better-auth/plugins";
import { createAccessControl } from "better-auth/plugins/access";
import { defaultStatements, ownerAc } from "better-auth/plugins/organization/access";
import { textIn } from "~/i18n/text";
import { networkOf } from "./client-network";
import * as schema from "./db/schema";
import { hashInviteToken } from "./invite-token";
import { resetLetter } from "./letters";
import { chosenLocale, LOCALE_COOKIE, localeCookieOptions, localeOf } from "./locale";
import { loginCodePlugin } from "./login-code";
import type { Db, Mailer } from "./platform";
import type { Settings } from "./platform/settings";
import { countAttempts, takeBackAttempts } from "./repo/attempts";
import { countUsers, findInvite } from "./repo/members";
import { findPerson, hasOpenInvitation, keepOnlyPassword, saveLocaleOf } from "./repo/people";
import { CHECKS_PASSWORD, limitsOn } from "./sign-in-limits";
import { providersPlugin } from "./sign-in-providers";

export const INVITE_TOKEN_HEADER = "x-tessera-invite";
export const INVITATION_LIFETIME_SECONDS = 7 * 24 * 60 * 60;
const BY_PASSWORD = "/sign-up/email";

export type AuthDeps = {
  db: Db;
  settings: Settings;
  mailer: Mailer | null;
  afterResponse(task: Promise<unknown>): void;
  resetPasswordUrl(token: string): string;
};

const accessControl = createAccessControl(defaultStatements);
const workspaceRoles = {
  owner: accessControl.newRole(ownerAc.statements),
  developer: accessControl.newRole({}),
  translator: accessControl.newRole({}),
};

type Newcomer = { email: string; proven: boolean; inviteToken: string | null };

export async function maySignUp(
  deps: Pick<AuthDeps, "db" | "settings">,
  { email, proven, inviteToken }: Newcomer,
): Promise<boolean> {
  if (deps.settings.signupMode === "open") return true;
  if (deps.settings.signupAllowlist.includes(email)) return true;
  const now = new Date();
  if (proven && (await hasOpenInvitation(deps.db, email, now))) return true;
  if (inviteToken !== null) {
    const invite = await findInvite(deps.db, await hashInviteToken(inviteToken));
    if (
      invite !== null &&
      invite.status === "pending" &&
      invite.expiresAt.getTime() > now.getTime() &&
      invite.email.toLowerCase() === email
    ) {
      return true;
    }
  }
  return (await countUsers(deps.db)) === 0;
}

const refuseSignUp = () =>
  new APIError("FORBIDDEN", {
    code: "SIGN_UP_BY_INVITATION",
    message: textIn("en")("authError.SIGN_UP_BY_INVITATION"),
  });

const refuseUnproven = () =>
  new APIError("FORBIDDEN", {
    code: "ADDRESS_NOT_VERIFIED",
    message: textIn("en")("authError.ADDRESS_NOT_VERIFIED"),
  });

const refuseAttempts = () =>
  new APIError("TOO_MANY_REQUESTS", {
    code: "TOO_MANY_ATTEMPTS",
    message: textIn("en")("authError.TOO_MANY_ATTEMPTS"),
  });

const emailIn = (body: unknown): string =>
  typeof body === "object" && body !== null && "email" in body
    ? String(body.email).toLowerCase()
    : "";

export function createAuth(deps: AuthDeps, requestPlugins: BetterAuthPlugin[] = []) {
  const { db, settings } = deps;
  const limitsFor = async (ctx: Parameters<typeof getSessionFromCtx>[0]) => {
    const { path, headers } = ctx;
    const ownPassword = path === "/verify-password" || path === "/change-password";
    return limitsOn({
      path,
      email: emailIn(ctx.body),
      network: headers === undefined ? null : networkOf(headers, settings.clientAddressHeader),
      userId: ownPassword ? ((await getSessionFromCtx(ctx))?.user.id ?? null) : null,
    });
  };

  return betterAuth({
    secret: settings.authSecret,
    baseURL: settings.appUrl,
    telemetry: { enabled: false },
    database: drizzleAdapter(db, {
      provider: "sqlite",
      schema: { ...schema, organization: schema.workspace },
    }),
    advanced: {
      ipAddress:
        settings.clientAddressHeader === undefined
          ? { disableIpTracking: true }
          : { ipAddressHeaders: [settings.clientAddressHeader] },
    },
    verification: { storeIdentifier: "hashed" },
    account: {
      updateAccountOnSignIn: false,
      accountLinking: {
        enabled: true,
        allowDifferentEmails: true,
        allowUnlinkingAll: deps.mailer !== null,
      },
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 10,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, token }) => {
        if (deps.mailer === null) return;
        const locale = (await findPerson(db, user.id))?.locale ?? "en";
        const url = deps.resetPasswordUrl(token);
        deps.afterResponse(deps.mailer.send(resetLetter(locale, user.email, url)));
      },
      onPasswordReset: async ({ user }) => {
        if (!user.emailVerified) await keepOnlyPassword(db, user.id, new Date());
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user, ctx) => {
            const email = user.email.toLowerCase();
            const proven = user.emailVerified === true;
            const byPassword = ctx?.path === BY_PASSWORD;
            if (!proven && !byPassword) throw refuseUnproven();
            const inviteToken = byPassword ? (ctx.headers?.get(INVITE_TOKEN_HEADER) ?? null) : null;
            if (!(await maySignUp(deps, { email, proven, inviteToken }))) throw refuseSignUp();
          },
        },
      },
      account: {
        create: {
          before: async (account) => ({
            data: { ...account, accessToken: null, refreshToken: null, idToken: null },
          }),
        },
      },
      session: {
        create: {
          after: async (session, ctx) => {
            if (!ctx?.headers) return;
            const chosen = chosenLocale(ctx.headers);
            const stored = (await findPerson(db, session.userId))?.locale ?? null;
            if (chosen === null && stored !== null) {
              ctx.setCookie(LOCALE_COOKIE, stored, localeCookieOptions);
              return;
            }
            const locale = chosen ?? localeOf(ctx.headers);
            if (locale !== stored) await saveLocaleOf(db, session.userId, locale);
          },
        },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        const limits = await limitsFor(ctx);
        if (limits.length > 0 && !(await countAttempts(db, limits, new Date()))) {
          throw refuseAttempts();
        }
        if (ctx.path !== BY_PASSWORD) return;
        const inviteToken = ctx.headers?.get(INVITE_TOKEN_HEADER) ?? null;
        const newcomer = { email: emailIn(ctx.body), proven: false, inviteToken };
        if (!(await maySignUp(deps, newcomer))) throw refuseSignUp();
      }),
      after: createAuthMiddleware(async (ctx) => {
        if (!CHECKS_PASSWORD.includes(ctx.path ?? "")) return;
        if (ctx.context.returned instanceof Error) return;
        await takeBackAttempts(db, await limitsFor(ctx));
      }),
    },
    plugins: [
      organization({
        ac: accessControl,
        roles: workspaceRoles,
        creatorRole: "owner",
        invitationExpiresIn: INVITATION_LIFETIME_SECONDS,
        cancelPendingInvitationsOnReInvite: true,
        requireEmailVerificationOnInvitation: false,
      }),
      loginCodePlugin(db),
      providersPlugin(settings.providers),
      ...requestPlugins,
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
