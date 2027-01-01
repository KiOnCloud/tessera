import { describe, expect, test } from "vitest";
import {
  type Access,
  type AccountAction,
  AuthzError,
  accessTo,
  authorize,
  authorizeInProject,
  authorizeKey,
  can,
  type Identity,
  KEY_SCOPES,
  type KeyScope,
  type Membership,
  mayTranslate,
  PERMISSIONS,
  type Permission,
  type ProjectAction,
  ROLES,
  type Role,
  RULES,
  requireLanguage,
  requireMember,
  type WorkspaceAction,
} from "./authz";

const allowedRoles: Record<WorkspaceAction, readonly Role[]> = {
  "member.list": ["owner", "developer", "translator"],
  "member.invite": ["owner"],
  "member.update": ["owner"],
  "member.remove": ["owner"],
  "invitation.cancel": ["owner"],
  "project.create": ["owner", "developer"],
  "workspace.delete": ["owner"],
  "ai.allowVendors": ["owner"],
  "ai.status": ["owner", "developer", "translator"],
  "plan.read": ["owner", "developer", "translator"],
  "plan.change": ["owner"],
};

const leastPermission: Record<ProjectAction, Permission> = {
  "project.read": "view",
  "project.status": "view",
  "string.list": "view",
  "operation.list": "view",
  "trash.list": "edit",
  "check.list": "view",
  "comment.list": "view",
  "screenshot.list": "view",
  "screenshot.update": "edit",
  "publication.list": "edit",
  "publication.publish": "edit",
  "publication.update": "manage",
  "comment.write": "view",
  "glossary.list": "view",
  "translation.save": "translate",
  "translation.bulk": "translate",
  "translation.draft": "translate",
  "translation.proofread": "translate",
  "project.updateAi": "manage",
  "operation.undo": "translate",
  "check.ignore": "translate",
  "memory.suggest": "translate",
  "translation.approve": "review",
  "key.create": "edit",
  "key.update": "edit",
  "key.delete": "edit",
  "key.bulk": "edit",
  "key.restore": "edit",
  "key.purge": "edit",
  "memory.update": "edit",
  "memory.export": "edit",
  "glossary.update": "edit",
  "file.import": "edit",
  "file.export": "edit",
  "check.update": "manage",
  "project.update": "manage",
  "project.delete": "manage",
  "apiKey.list": "manage",
  "apiKey.create": "manage",
  "apiKey.revoke": "manage",
  "webhook.list": "manage",
  "webhook.update": "manage",
  "website.list": "edit",
  "website.update": "manage",
};

const keyActions: Partial<Record<ProjectAction, readonly KeyScope[]>> = {
  "string.list": ["read"],
  "key.create": ["write"],
  "screenshot.list": ["read"],
  "screenshot.update": ["write"],
  "publication.list": ["read"],
  "publication.publish": ["write"],
  "key.update": ["write"],
  "key.delete": ["write"],
  "key.bulk": ["write"],
  "key.restore": ["write"],
  "key.purge": ["write"],
  "operation.list": ["read"],
  "trash.list": ["read"],
  "operation.undo": ["write"],
  "check.ignore": ["write"],
  "translation.proofread": ["write"],
  "memory.suggest": ["read"],
  "glossary.list": ["read"],
  "glossary.update": ["write"],
  "translation.bulk": ["write", "translate"],
  "translation.save": ["write", "translate"],
  "translation.approve": ["write", "translate"],
  "project.status": ["read"],
  "check.list": ["read"],
  "comment.list": ["read"],
  "comment.write": ["write", "translate"],
  "memory.export": ["read"],
  "file.export": ["read"],
  "memory.update": ["write"],
  "file.import": ["write", "translate"],
};

const beforeProjectAccess: Record<Role, readonly ProjectAction[]> = {
  owner: Object.keys(leastPermission) as ProjectAction[],
  developer: (Object.keys(leastPermission) as ProjectAction[]).filter(
    (action) => action !== "project.delete",
  ),
  translator: (Object.keys(leastPermission) as ProjectAction[]).filter((action) =>
    ["view", "translate", "review"].includes(leastPermission[action]),
  ),
};

const accountActions: readonly AccountAction[] = [
  "account.signOut",
  "account.update",
  "account.delete",
  "notification.list",
  "notification.update",
  "connection.list",
  "connection.approve",
  "connection.end",
  "project.list",
  "workspace.create",
  "workspace.switch",
  "invitation.accept",
];

const user = { id: "u1", email: "ana@example.com", name: "Ana" };
const membershipWith = (
  role: Role,
  chosenProjects: Membership["chosenProjects"] = null,
  languages: string[] = [],
): Membership => ({ workspaceId: "w1", memberId: "m1", role, languages, chosenProjects });
const identityWith = (role: Role): Identity => ({ user, membership: membershipWith(role) });
const passes = (run: () => void) => {
  try {
    run();
    return true;
  } catch (error) {
    if (error instanceof AuthzError && error.status === 403) return false;
    throw error;
  }
};

describe("permission matrix", () => {
  test("every action is covered by this test", () => {
    expect(Object.keys(RULES).sort()).toEqual(
      [...Object.keys(allowedRoles), ...Object.keys(leastPermission), ...accountActions].sort(),
    );
  });

  for (const [action, roles] of Object.entries(allowedRoles) as [WorkspaceAction, Role[]][]) {
    for (const role of ROLES) {
      const allowed = roles.includes(role);
      test(`${role} ${allowed ? "may" : "may not"} ${action}`, () => {
        expect(can(role, action)).toBe(allowed);
        expect(passes(() => authorize(action, identityWith(role)))).toBe(allowed);
      });
    }
  }

  for (const [action, least] of Object.entries(leastPermission) as [ProjectAction, Permission][]) {
    test(`${action} takes the right to ${least}`, () => {
      const allowed = PERMISSIONS.filter((permission) =>
        passes(() => authorizeInProject(action, "owner", { permission, languages: null })),
      );
      expect(allowed).toEqual(PERMISSIONS.slice(PERMISSIONS.indexOf(least)));
    });

    test(`an API key may ${action} with ${keyActions[action]?.join(" or ") ?? "no scope"}`, () => {
      const allowed = KEY_SCOPES.filter((scope) => passes(() => authorizeKey(action, [scope])));
      expect(allowed).toEqual(keyActions[action] ?? []);
    });
  }

  for (const role of ROLES) {
    test(`a ${role} without chosen projects keeps the rights of the role`, () => {
      const access = accessTo(membershipWith(role), "p1");
      if (access === null) throw new Error("expected access");
      const allowed = (Object.keys(leastPermission) as ProjectAction[]).filter((action) =>
        passes(() => authorizeInProject(action, role, access)),
      );
      expect(allowed.sort()).toEqual([...beforeProjectAccess[role]].sort());
    });
  }
});

describe("access to a project", () => {
  const chosen = { p1: { permission: "translate", languages: ["vi"] } } as const;

  test("a member with chosen projects opens only those, with the rights given there", () => {
    for (const role of ["developer", "translator"] as const) {
      expect(accessTo(membershipWith(role, chosen), "p1")).toEqual(chosen.p1);
      expect(accessTo(membershipWith(role, chosen), "p2")).toBeNull();
    }
  });

  test("an owner opens every project whatever was chosen before", () => {
    expect(accessTo(membershipWith("owner", chosen), "p2")).toEqual({
      permission: "manage",
      languages: null,
    });
  });

  test("a project name that every object has is not access", () => {
    expect(accessTo(membershipWith("developer", {}), "constructor")).toBeNull();
  });
});

describe("translating a language", () => {
  const inVietnamese: Access = { permission: "translate", languages: ["vi"] };

  test("a limited person writes only the languages given, and approves none", () => {
    expect(mayTranslate(inVietnamese, "vi")).toBe(true);
    expect(mayTranslate(inVietnamese, "de")).toBe(false);
    expect(mayTranslate(inVietnamese, "vi", "review")).toBe(false);
    expect(mayTranslate({ permission: "review", languages: [] }, "vi")).toBe(false);
  });

  test("without a list a person writes every language, unless they may only view", () => {
    expect(mayTranslate({ permission: "review", languages: null }, "de", "review")).toBe(true);
    expect(mayTranslate({ permission: "edit", languages: null }, "de", "review")).toBe(true);
    expect(mayTranslate({ permission: "view", languages: null }, "de")).toBe(false);
  });

  test("a refusal says what the person may do and what is missing", () => {
    expect(() => requireLanguage(inVietnamese, "de")).toThrow(
      "You are not assigned to translate de.",
    );
    expect(() => requireLanguage({ permission: "view", languages: null }, "vi")).toThrow(
      "In this project you can view it. This takes the right to translate.",
    );
  });
});

describe("authorize", () => {
  test("a visitor who is not signed in gets 401 for every action", () => {
    const refused = expect.objectContaining({ status: 401, message: "Sign in to continue." });
    for (const action of [...accountActions, ...(Object.keys(allowedRoles) as WorkspaceAction[])]) {
      expect(() => authorize(action, null)).toThrow(refused);
    }
    expect(() => requireMember(null)).toThrow(refused);
  });

  test("account actions need a session but no workspace", () => {
    for (const action of accountActions) {
      expect(authorize(action, { user, membership: null })).toEqual({ user });
    }
  });

  test("a signed-in user outside the workspace gets 403", () => {
    const outside = { user, membership: null };
    const refused = expect.objectContaining({ status: 403 });
    expect(() => authorize("member.list", outside)).toThrow(refused);
    expect(() => requireMember(outside)).toThrow(refused);
  });

  test("a refusal names the role and the action", () => {
    expect(() => authorize("member.invite", identityWith("translator"))).toThrow(
      "Your role (translator) is not allowed to do this (member.invite).",
    );
  });
});
