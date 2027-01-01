import type { Feature } from "./features";

export const ROLES = ["owner", "developer", "translator"] as const;
export type Role = (typeof ROLES)[number];

type Rule = { feature?: Feature } & (
  | { scope: "account" }
  | { scope: "workspace"; roles: readonly Role[] }
);

export const RULES = {
  "account.signOut": { scope: "account" },
  "account.update": { scope: "account" },
  "account.delete": { scope: "account" },
  "workspace.create": { scope: "account" },
  "workspace.switch": { scope: "account" },
  "invitation.accept": { scope: "account" },
  "workspace.delete": { scope: "workspace", roles: ["owner"] },
  "member.list": { scope: "workspace", roles: ROLES },
  "member.invite": { scope: "workspace", roles: ["owner"] },
  "member.update": { scope: "workspace", roles: ["owner"] },
  "member.remove": { scope: "workspace", roles: ["owner"] },
  "invitation.cancel": { scope: "workspace", roles: ["owner"] },
  "project.list": { scope: "workspace", roles: ROLES },
  "project.create": { scope: "workspace", roles: ["owner", "developer"] },
  "project.update": { scope: "workspace", roles: ["owner", "developer"] },
  "project.delete": { scope: "workspace", roles: ["owner"] },
  "string.list": { scope: "workspace", roles: ROLES },
  "key.create": { scope: "workspace", roles: ["owner", "developer"] },
  "key.update": { scope: "workspace", roles: ["owner", "developer"] },
  "key.delete": { scope: "workspace", roles: ["owner", "developer"] },
  "key.bulk": { scope: "workspace", roles: ["owner", "developer"] },
  "key.restore": { scope: "workspace", roles: ["owner", "developer"] },
  "key.purge": { scope: "workspace", roles: ["owner", "developer"] },
  "translation.bulk": { scope: "workspace", roles: ROLES },
  "operation.list": { scope: "workspace", roles: ROLES },
  "operation.undo": { scope: "workspace", roles: ROLES },
  "translation.save": { scope: "workspace", roles: ROLES },
  "translation.approve": { scope: "workspace", roles: ROLES },
  "translation.draft": { scope: "workspace", roles: ROLES },
  "ai.status": { scope: "workspace", roles: ROLES },
  "check.list": { scope: "workspace", roles: ROLES },
  "check.ignore": { scope: "workspace", roles: ROLES },
  "check.update": { scope: "workspace", roles: ["owner", "developer"] },
  "memory.suggest": { scope: "workspace", roles: ROLES },
  "memory.update": { scope: "workspace", roles: ["owner", "developer"] },
  "memory.export": { scope: "workspace", roles: ["owner", "developer"] },
  "glossary.list": { scope: "workspace", roles: ROLES },
  "glossary.update": { scope: "workspace", roles: ["owner", "developer"] },
  "file.import": { scope: "workspace", roles: ["owner", "developer"] },
  "file.export": { scope: "workspace", roles: ["owner", "developer"] },
  "apiKey.list": { scope: "workspace", roles: ["owner", "developer"] },
  "apiKey.create": { scope: "workspace", roles: ["owner", "developer"] },
  "apiKey.revoke": { scope: "workspace", roles: ["owner", "developer"] },
} as const satisfies Record<string, Rule>;

export type Action = keyof typeof RULES;
export type AccountAction = {
  [A in Action]: (typeof RULES)[A] extends { scope: "account" } ? A : never;
}[Action];
export type WorkspaceAction = Exclude<Action, AccountAction>;

export type SignedInUser = { id: string; email: string; name: string };
export type Membership = {
  workspaceId: string;
  memberId: string;
  role: Role;
  languages: readonly string[];
};
export type Identity = { user: SignedInUser; membership: Membership | null };
export type Actor = { user: SignedInUser; membership: Membership };
export type Authorized<A extends Action> = A extends WorkspaceAction
  ? Actor
  : { user: SignedInUser };

export class AuthzError extends Error {
  readonly status: 401 | 403;

  constructor(status: 401 | 403, message: string) {
    super(message);
    this.name = "AuthzError";
    this.status = status;
  }
}

export function isRole(value: unknown): value is Role {
  return ROLES.some((role) => role === value);
}

export function can(role: Role, action: WorkspaceAction): boolean {
  const roles: readonly Role[] = RULES[action].roles;
  return roles.includes(role);
}

export function mayTranslate(
  membership: Pick<Membership, "role" | "languages">,
  lang: string,
): boolean {
  return membership.role !== "translator" || membership.languages.includes(lang);
}

export function featureOf(action: Action): Feature | undefined {
  const rule: Rule = RULES[action];
  return rule.feature;
}

export function authorize<A extends Action>(action: A, identity: Identity | null): Authorized<A>;
export function authorize(
  action: Action,
  identity: Identity | null,
): Actor | { user: SignedInUser } {
  if (identity === null) {
    throw new AuthzError(401, "Sign in to continue.");
  }
  const rule: Rule = RULES[action];
  if (rule.scope === "account") {
    return { user: identity.user };
  }
  if (identity.membership === null) {
    throw new AuthzError(403, "You are not a member of the selected workspace.");
  }
  if (!rule.roles.includes(identity.membership.role)) {
    throw new AuthzError(
      403,
      `Your role (${identity.membership.role}) is not allowed to do this (${action}).`,
    );
  }
  return { user: identity.user, membership: identity.membership };
}
