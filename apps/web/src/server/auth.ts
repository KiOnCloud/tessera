import { type BetterAuthPlugin, betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { organization } from "better-auth/plugins";
import { createAccessControl } from "better-auth/plugins/access";
import { defaultStatements, ownerAc } from "better-auth/plugins/organization/access";
import * as schema from "./db/schema";
import { hashInviteToken } from "./invite-token";
import type { Db, Mailer } from "./platform";
import type { Settings } from "./platform/settings";
import { countUsers, findInvite } from "./repo/members";

export const INVITE_TOKEN_HEADER = "x-tessera-invite";
export const INVITATION_LIFETIME_SECONDS = 7 * 24 * 60 * 60;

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

async function maySignUp(
  deps: AuthDeps,
  email: string,
  inviteToken: string | null,
): Promise<boolean> {
  if (deps.settings.signupMode === "open") return true;
  if (deps.settings.signupAllowlist.includes(email)) return true;
  if (inviteToken !== null) {
    const invite = await findInvite(deps.db, await hashInviteToken(inviteToken));
    if (
      invite !== null &&
      invite.status === "pending" &&
      invite.expiresAt.getTime() > Date.now() &&
      invite.email.toLowerCase() === email
    ) {
      return true;
    }
  }
  return (await countUsers(deps.db)) === 0;
}

export function createAuth(deps: AuthDeps, requestPlugins: BetterAuthPlugin[] = []) {
  return betterAuth({
    secret: deps.settings.authSecret,
    baseURL: deps.settings.appUrl,
    telemetry: { enabled: false },
    database: drizzleAdapter(deps.db, {
      provider: "sqlite",
      schema: { ...schema, organization: schema.workspace },
    }),
    verification: { storeIdentifier: "hashed" },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 10,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, token }) => {
        if (deps.mailer === null) return;
        const url = deps.resetPasswordUrl(token);
        deps.afterResponse(
          deps.mailer.send({
            to: user.email,
            subject: "Reset your Tessera password",
            text: `Open this link to choose a new password. It works once and expires in one hour.\n\n${url}\n\nIf you did not ask for this, ignore this email.`,
            html: `<p>Open this link to choose a new password. It works once and expires in one hour.</p><p><a href="${url}">${url}</a></p><p>If you did not ask for this, ignore this email.</p>`,
          }),
        );
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/sign-up/email") return;
        const email = String(ctx.body?.email ?? "").toLowerCase();
        const inviteToken = ctx.headers?.get(INVITE_TOKEN_HEADER) ?? null;
        if (!(await maySignUp(deps, email, inviteToken))) {
          throw new APIError("FORBIDDEN", {
            message:
              "Sign-up is by invitation only. Ask a workspace owner for an invite link, then open it to create your account.",
          });
        }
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
      ...requestPlugins,
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
