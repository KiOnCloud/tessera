import { createServerFn } from "@tanstack/react-start";
import { INVITE_TOKEN_HEADER } from "../auth";
import type { Role } from "../authz";
import type { Feature } from "../features";
import { guarded, publicFn } from "../guard";
import { resolveIdentity } from "../identity";
import { fields, text } from "../input";
import { runJobsSoon } from "../jobs/due";
import { platform } from "../platform";
import { type AccountEnd, deleteAccount, readAccountEnd } from "../repo/deletion";
import { listWorkspacesOf, type WorkspaceSummary } from "../repo/members";
import { listProjects, type Project } from "../repo/projects";
import { auth, team } from "../request";
import { describeInvite, type InviteSummary, switchWorkspace } from "../team";

export type AppContext = {
  user: { id: string; name: string; email: string };
  workspaces: WorkspaceSummary[];
  active: { workspaceId: string; role: Role; languages: readonly string[] } | null;
  projects: Project[];
  features: readonly Feature[];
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
      const membership =
        identity.membership ?? (first ? { workspaceId: first.id, role: first.role } : null);
      return {
        user: identity.user,
        features: platform.env.features,
        workspaces,
        projects: membership ? await listProjects(platform.db, membership.workspaceId) : [],
        active: membership && {
          workspaceId: membership.workspaceId,
          role: membership.role,
          languages: identity.membership?.languages ?? [],
        },
      };
    },
  ),
);

export const getSignInOptions = createServerFn({ method: "GET" }).handler(
  publicFn(
    "the sign-in pages say whether reset email and open sign-up are available",
    async () => ({
      resetEmailAvailable: platform.mailer !== null,
      openSignUp: platform.env.signupMode === "open",
    }),
  ),
);

export const signIn = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const body = fields(input);
    return { email: text(body.email, "Email"), password: text(body.password, "Password") };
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
      name: text(body.name, "Name", 80),
      email: text(body.email, "Email"),
      password: text(body.password, "Password"),
      inviteToken: body.inviteToken === undefined ? null : text(body.inviteToken, "Invite link"),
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

export const renameAccountFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({ name: text(fields(input).name, "Name", 80).trim() }))
  .handler(
    guarded("account.update", async ({ data, headers }) => {
      await auth.api.updateUser({ body: { name: data.name }, headers });
    }),
  );

export const deleteAccountFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({ password: text(fields(input).password, "Password") }))
  .handler(
    guarded("account.delete", async ({ data, headers, user }) => {
      await auth.api.verifyPassword({ body: data, headers });
      await deleteAccount(platform.db, user.id, new Date());
      runJobsSoon();
    }),
  );

export const requestPasswordReset = createServerFn({ method: "POST" })
  .validator((input: unknown) => ({ email: text(fields(input).email, "Email") }))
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
      token: text(body.token, "Reset link"),
      newPassword: text(body.newPassword, "Password"),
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
};

export const getInvite = createServerFn({ method: "GET" })
  .validator((input: unknown) => ({ token: text(fields(input).token, "Invite link") }))
  .handler(
    publicFn(
      "the invite page shows the invitation before the visitor has an account",
      async ({ data, headers }): Promise<InvitePage> => {
        const identity = await resolveIdentity({ auth, db: platform.db }, headers);
        return {
          invite: await describeInvite(team, data.token, new Date()),
          signedInEmail: identity?.user.email ?? null,
          aiDraft: platform.env.ai.apiKey !== undefined,
        };
      },
    ),
  );
