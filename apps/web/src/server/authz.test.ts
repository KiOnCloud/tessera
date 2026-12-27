import { describe, expect, test } from "vitest";
import {
  type Action,
  AuthzError,
  authorize,
  can,
  type Identity,
  ROLES,
  type Role,
  RULES,
  type WorkspaceAction,
} from "./authz";

const allowedRoles: Record<WorkspaceAction, readonly Role[]> = {
  "member.list": ["owner", "developer", "translator"],
  "member.invite": ["owner"],
  "member.update": ["owner"],
  "member.remove": ["owner"],
  "invitation.cancel": ["owner"],
};

const accountActions: readonly Action[] = [
  "account.signOut",
  "workspace.create",
  "workspace.switch",
  "invitation.accept",
];

const user = { id: "u1", email: "ana@example.com", name: "Ana" };
const identityWith = (role: Role): Identity => ({
  user,
  membership: { workspaceId: "w1", memberId: "m1", role, languages: [] },
});

describe("permission matrix", () => {
  test("every action is covered by this test", () => {
    expect(Object.keys(RULES).sort()).toEqual(
      [...Object.keys(allowedRoles), ...accountActions].sort(),
    );
  });

  for (const [action, roles] of Object.entries(allowedRoles) as [WorkspaceAction, Role[]][]) {
    for (const role of ROLES) {
      const allowed = roles.includes(role);
      test(`${role} ${allowed ? "may" : "may not"} ${action}`, () => {
        expect(can(role, action)).toBe(allowed);
        if (allowed) {
          expect(authorize(action, identityWith(role)).membership.role).toBe(role);
        } else {
          expect(() => authorize(action, identityWith(role))).toThrow(AuthzError);
        }
      });
    }
  }
});

describe("authorize", () => {
  test("a visitor who is not signed in gets 401 for every action", () => {
    for (const action of Object.keys(RULES) as Action[]) {
      expect(() => authorize(action, null)).toThrow(
        expect.objectContaining({ status: 401, message: "Sign in to continue." }),
      );
    }
  });

  test("account actions need a session but no workspace", () => {
    for (const action of accountActions) {
      expect(authorize(action, { user, membership: null })).toEqual({ user });
    }
  });

  test("a signed-in user outside the workspace gets 403 for workspace actions", () => {
    expect(() => authorize("member.list", { user, membership: null })).toThrow(
      expect.objectContaining({ status: 403 }),
    );
  });

  test("a refusal names the role and the action", () => {
    expect(() => authorize("member.invite", identityWith("translator"))).toThrow(
      "Your role (translator) is not allowed to do this (member.invite).",
    );
  });
});
