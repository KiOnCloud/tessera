import { describe, expect, test } from "vitest";
import {
  type Action,
  AuthzError,
  authorize,
  can,
  type Identity,
  mayTranslate,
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
  "project.list": ["owner", "developer", "translator"],
  "project.create": ["owner", "developer"],
  "project.update": ["owner", "developer"],
  "project.delete": ["owner"],
  "workspace.delete": ["owner"],
  "string.list": ["owner", "developer", "translator"],
  "key.create": ["owner", "developer"],
  "key.update": ["owner", "developer"],
  "key.delete": ["owner", "developer"],
  "key.bulk": ["owner", "developer"],
  "key.restore": ["owner", "developer"],
  "key.purge": ["owner", "developer"],
  "translation.bulk": ["owner", "developer", "translator"],
  "operation.list": ["owner", "developer", "translator"],
  "operation.undo": ["owner", "developer", "translator"],
  "translation.save": ["owner", "developer", "translator"],
  "translation.approve": ["owner", "developer", "translator"],
  "translation.draft": ["owner", "developer", "translator"],
  "ai.status": ["owner", "developer", "translator"],
  "check.list": ["owner", "developer", "translator"],
  "check.ignore": ["owner", "developer", "translator"],
  "check.update": ["owner", "developer"],
  "memory.suggest": ["owner", "developer", "translator"],
  "memory.update": ["owner", "developer"],
  "memory.export": ["owner", "developer"],
  "glossary.list": ["owner", "developer", "translator"],
  "glossary.update": ["owner", "developer"],
  "file.import": ["owner", "developer"],
  "file.export": ["owner", "developer"],
  "apiKey.list": ["owner", "developer"],
  "apiKey.create": ["owner", "developer"],
  "apiKey.revoke": ["owner", "developer"],
};

const accountActions: readonly Action[] = [
  "account.signOut",
  "account.update",
  "account.delete",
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

describe("translating a language", () => {
  test("a translator may translate only the languages assigned to them", () => {
    const translator = { role: "translator" as const, languages: ["vi", "ja"] };
    expect(mayTranslate(translator, "vi")).toBe(true);
    expect(mayTranslate(translator, "de")).toBe(false);
    expect(mayTranslate({ role: "translator", languages: [] }, "vi")).toBe(false);
  });

  test("an owner and a developer may translate every language", () => {
    expect(mayTranslate({ role: "owner", languages: [] }, "de")).toBe(true);
    expect(mayTranslate({ role: "developer", languages: [] }, "de")).toBe(true);
  });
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
