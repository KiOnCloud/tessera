import { PERMISSIONS, type Permission } from "@tessera/core/permissions";
import { type TextValues, untranslated } from "~/i18n/text";
import type { Feature } from "./features";
import { type Shown, ShownError } from "./shown-error";

export const ROLES = ["owner", "developer", "translator"] as const;
export type Role = (typeof ROLES)[number];

export { PERMISSIONS, type Permission };

export const KEY_SCOPES = ["read", "write", "translate"] as const;
export type KeyScope = (typeof KEY_SCOPES)[number];

export type Access = { permission: Permission; languages: readonly string[] | null };

type Rule = { feature?: Feature } & (
  | { scope: "account"; keys?: readonly KeyScope[] }
  | { scope: "workspace"; roles: readonly Role[] }
  | {
      scope: "project";
      needs: Permission;
      roles?: readonly Role[];
      keys?: readonly KeyScope[];
    }
);

export const RULES = {
  "account.signOut": { scope: "account" },
  "account.update": { scope: "account" },
  "account.delete": { scope: "account" },
  "notification.list": { scope: "account", keys: ["read"] },
  "notification.update": { scope: "account", keys: ["read"] },
  "connection.list": { scope: "account" },
  "connection.approve": { scope: "account" },
  "connection.end": { scope: "account", keys: KEY_SCOPES },
  "project.list": { scope: "account", keys: ["read"] },
  "workspace.create": { scope: "account" },
  "workspace.switch": { scope: "account" },
  "invitation.accept": { scope: "account" },
  "workspace.delete": { scope: "workspace", roles: ["owner"] },
  "member.list": { scope: "workspace", roles: ROLES },
  "member.invite": { scope: "workspace", roles: ["owner"] },
  "member.update": { scope: "workspace", roles: ["owner"] },
  "member.remove": { scope: "workspace", roles: ["owner"] },
  "invitation.cancel": { scope: "workspace", roles: ["owner"] },
  "plan.read": { scope: "workspace", roles: ROLES, feature: "billing" },
  "plan.change": { scope: "workspace", roles: ["owner"], feature: "billing" },
  "project.read": { scope: "project", needs: "view" },
  "project.create": { scope: "workspace", roles: ["owner", "developer"] },
  "project.update": { scope: "project", needs: "manage" },
  "project.delete": { scope: "project", needs: "manage", roles: ["owner"] },
  "project.status": { scope: "project", needs: "view", keys: ["read"] },
  "string.list": { scope: "project", needs: "view", keys: ["read"] },
  "key.create": { scope: "project", needs: "edit", keys: ["write"] },
  "key.update": { scope: "project", needs: "edit", keys: ["write"] },
  "key.delete": { scope: "project", needs: "edit", keys: ["write"] },
  "key.bulk": { scope: "project", needs: "edit", keys: ["write"] },
  "key.restore": { scope: "project", needs: "edit", keys: ["write"] },
  "key.purge": { scope: "project", needs: "edit", keys: ["write"] },
  "translation.bulk": { scope: "project", needs: "translate", keys: ["write", "translate"] },
  "operation.list": { scope: "project", needs: "view", keys: ["read"] },
  "trash.list": { scope: "project", needs: "edit", keys: ["read"] },
  "operation.undo": { scope: "project", needs: "translate", keys: ["write"] },
  "translation.save": { scope: "project", needs: "translate", keys: ["write", "translate"] },
  "translation.approve": { scope: "project", needs: "review", keys: ["write", "translate"] },
  "translation.draft": { scope: "project", needs: "translate" },
  "translation.proofread": { scope: "project", needs: "translate", keys: ["write"] },
  "project.updateAi": { scope: "project", needs: "manage" },
  "ai.allowVendors": { scope: "workspace", roles: ["owner"], feature: "ai-vendors" },
  "ai.status": { scope: "workspace", roles: ROLES },
  "screenshot.list": { scope: "project", needs: "view", keys: ["read"] },
  "screenshot.update": { scope: "project", needs: "edit", keys: ["write"] },
  "comment.list": { scope: "project", needs: "view", keys: ["read"] },
  "comment.write": { scope: "project", needs: "view", keys: ["write", "translate"] },
  "check.list": { scope: "project", needs: "view", keys: ["read"] },
  "check.ignore": { scope: "project", needs: "translate", keys: ["write"] },
  "check.update": { scope: "project", needs: "manage" },
  "memory.suggest": { scope: "project", needs: "translate", keys: ["read"] },
  "memory.update": { scope: "project", needs: "edit", keys: ["write"] },
  "memory.export": { scope: "project", needs: "edit", keys: ["read"] },
  "glossary.list": { scope: "project", needs: "view", keys: ["read"] },
  "glossary.update": { scope: "project", needs: "edit", keys: ["write"] },
  "file.import": { scope: "project", needs: "edit", keys: ["write", "translate"] },
  "file.export": { scope: "project", needs: "edit", keys: ["read"] },
  "publication.list": { scope: "project", needs: "edit", keys: ["read"] },
  "publication.publish": { scope: "project", needs: "edit", keys: ["write"] },
  "publication.update": { scope: "project", needs: "manage" },
  "website.list": { scope: "project", needs: "edit" },
  "website.update": { scope: "project", needs: "manage" },
  "apiKey.list": { scope: "project", needs: "manage" },
  "apiKey.create": { scope: "project", needs: "manage" },
  "apiKey.revoke": { scope: "project", needs: "manage" },
  "webhook.list": { scope: "project", needs: "manage" },
  "webhook.update": { scope: "project", needs: "manage" },
} as const satisfies Record<string, Rule>;

export type Action = keyof typeof RULES;
type ActionOf<Scope extends Rule["scope"]> = {
  [A in Action]: (typeof RULES)[A] extends { scope: Scope } ? A : never;
}[Action];
export type AccountAction = ActionOf<"account">;
export type WorkspaceAction = ActionOf<"workspace">;
export type ProjectAction = ActionOf<"project">;

export type SignedInUser = { id: string; email: string; name: string };
export type Membership = {
  workspaceId: string;
  memberId: string;
  role: Role;
  languages: readonly string[];
  chosenProjects: Readonly<Record<string, Access>> | null;
};
export type Identity = { user: SignedInUser; membership: Membership | null };
export type Actor = { user: SignedInUser; membership: Membership };
export type Authorized<A extends AccountAction | WorkspaceAction> = A extends WorkspaceAction
  ? Actor
  : { user: SignedInUser };

export class AuthzError extends ShownError {
  readonly status: 401 | 403;

  constructor(status: 401 | 403, shown: Shown, values?: TextValues) {
    super(shown, values);
    this.name = "AuthzError";
    this.status = status;
  }
}

const isOneOf =
  <T extends string>(known: readonly T[]) =>
  (value: unknown): value is T =>
    known.some((entry) => entry === value);

export const isRole = isOneOf(ROLES);
export const isPermission = isOneOf(PERMISSIONS);
export const isKeyScope = isOneOf(KEY_SCOPES);

export const EVERYTHING: Access = { permission: "manage", languages: null };

const rank = (permission: Permission) => PERMISSIONS.indexOf(permission);

export const takesLanguages = (permission: Permission): boolean =>
  permission === "translate" || permission === "review";

export function accessTo(
  membership: Pick<Membership, "role" | "languages" | "chosenProjects">,
  projectId: string,
): Access | null {
  if (membership.role === "owner") return EVERYTHING;
  const chosen = membership.chosenProjects;
  if (chosen !== null) {
    return Object.hasOwn(chosen, projectId) ? (chosen[projectId] ?? null) : null;
  }
  return membership.role === "developer"
    ? EVERYTHING
    : { permission: "review", languages: membership.languages };
}

export const allows = (access: Access, needed: Permission): boolean =>
  rank(access.permission) >= rank(needed);

export const mayTranslate = (
  access: Access,
  lang: string,
  needed: "translate" | "review" = "translate",
): boolean =>
  allows(access, needed) && (access.languages === null || access.languages.includes(lang));

export function requireLanguage(
  access: Access,
  lang: string,
  needed: "translate" | "review" = "translate",
): void {
  if (mayTranslate(access, lang, needed)) return;
  throw allows(access, needed)
    ? new AuthzError(403, "refusal.notAssigned", { lang })
    : permissionRefused(access, needed);
}

export const permissionRefused = (access: Access, needed: Permission) =>
  new AuthzError(403, "refusal.needsPermission", {
    held: { key: `permissionName.${access.permission}` },
    needed: { key: `permissionName.${needed}` },
  });

export function can(role: Role, action: WorkspaceAction): boolean {
  const roles: readonly Role[] = RULES[action].roles;
  return roles.includes(role);
}

export function canInProject(role: Role, access: Access, action: ProjectAction): boolean {
  const rule: Extract<Rule, { scope: "project" }> = RULES[action];
  return allows(access, rule.needs) && (rule.roles?.includes(role) ?? true);
}

export function featureOf(action: Action): Feature | undefined {
  const rule: Rule = RULES[action];
  return rule.feature;
}

export function authorize<A extends AccountAction | WorkspaceAction>(
  action: A,
  identity: Identity | null,
): Authorized<A>;
export function authorize(
  action: AccountAction | WorkspaceAction,
  identity: Identity | null,
): Actor | { user: SignedInUser } {
  if (identity === null) throw new AuthzError(401, "refusal.signIn");
  const rule: Exclude<Rule, { scope: "project" }> = RULES[action];
  if (rule.scope === "account") return { user: identity.user };
  const actor = requireMember(identity);
  if (!rule.roles.includes(actor.membership.role)) throw roleRefused(actor.membership.role, action);
  return actor;
}

const roleRefused = (role: Role, action: Action) =>
  new AuthzError(403, "refusal.roleNotAllowed", { role: { key: `roleName.${role}` }, action });

export function requireMember(identity: Identity | null): Actor {
  if (identity === null) throw new AuthzError(401, "refusal.signIn");
  if (identity.membership === null) {
    throw new AuthzError(403, "refusal.notMemberOfSelected");
  }
  return { user: identity.user, membership: identity.membership };
}

export function authorizeInProject(action: ProjectAction, role: Role, access: Access): void {
  if (canInProject(role, access, action)) return;
  const { needs } = RULES[action];
  throw allows(access, needs) ? roleRefused(role, action) : permissionRefused(access, needs);
}

export type KeyAction = {
  [A in Action]: (typeof RULES)[A] extends { keys: readonly KeyScope[] } ? A : never;
}[Action];

export const scopesFor = (action: KeyAction): readonly KeyScope[] => RULES[action].keys;

export function authorizeKey(
  action: ProjectAction | AccountAction,
  scopes: readonly KeyScope[],
): void {
  const rule: Exclude<Rule, { scope: "workspace" }> = RULES[action];
  if (rule.keys === undefined) {
    throw new AuthzError(403, untranslated(`An API key is not allowed to do this (${action}).`));
  }
  requireScope(scopes, rule.keys);
}

export function requireScope(held: readonly KeyScope[], anyOf: readonly KeyScope[]): void {
  if (anyOf.some((scope) => held.includes(scope))) return;
  throw new AuthzError(
    403,
    untranslated(
      `This API key or connection may ${held.join(" and ")}, and this takes the scope ${anyOf.join(" or ")}. Create a key with that scope in the project's settings, or connect again and allow it.`,
    ),
  );
}
