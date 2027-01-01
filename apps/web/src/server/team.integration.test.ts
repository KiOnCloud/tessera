import { expect, test } from "vitest";
import { sellPlans } from "../../test/billing-fixture";
import { createTeamHarness } from "../../test/team-harness";
import { authorize } from "./authz";
import { invitation, inviteLink, member, verification, workspacePlan } from "./db/schema";
import { resolveIdentity } from "./identity";
import { listMembers, listPendingInvitations, listWorkspacesOf } from "./repo/members";
import {
  acceptInvite,
  cancelInvitation,
  createWorkspace,
  describeInvite,
  inviteMember,
  removeMember,
  renewInviteLink,
  switchWorkspace,
  updateMember,
} from "./team";

type Harness = Awaited<ReturnType<typeof createTeamHarness>>;

const now = () => new Date();

async function ownerWithWorkspace(harness: Harness, email: string, name: string) {
  const headers = await harness.signUp(email);
  const { workspaceId } = await createWorkspace(harness.deps, headers, name);
  const identity = await resolveIdentity(harness, headers);
  return { headers, workspaceId, actor: authorize("member.invite", identity) };
}

async function invite(
  harness: Harness,
  owner: Awaited<ReturnType<typeof ownerWithWorkspace>>,
  email: string,
  role: "developer" | "translator",
  languages: string[],
) {
  const { link, emailed } = await inviteMember(harness.deps, owner.headers, owner.actor, {
    email,
    role,
    languages,
    projects: null,
    workspaceName: "Acme",
  });
  return { token: harness.tokenOf(link), link, emailed };
}

test("the first person on an empty database signs up and owns the workspace they create", async () => {
  const harness = await createTeamHarness();

  const owner = await ownerWithWorkspace(harness, "owner@acme.test", "Acme");

  expect(owner.actor.membership).toMatchObject({ workspaceId: owner.workspaceId, role: "owner" });
  expect(await listWorkspacesOf(harness.db, owner.actor.user.id)).toEqual([
    { id: owner.workspaceId, name: "Acme", role: "owner" },
  ]);
});

test("an email with no invitation and not on the allow-list cannot sign up", async () => {
  const harness = await createTeamHarness({ signupAllowlist: ["friend@acme.test"] });
  await harness.signUp("owner@acme.test");

  await expect(harness.signUp("stranger@else.test")).rejects.toThrow(
    "Sign-up is by invitation only",
  );
  await expect(harness.signUp("friend@acme.test")).resolves.toBeInstanceOf(Headers);
});

test("open sign-up mode lets anyone register", async () => {
  const harness = await createTeamHarness({ signupMode: "open" });
  await harness.signUp("owner@acme.test");

  await expect(harness.signUp("stranger@else.test")).resolves.toBeInstanceOf(Headers);
});

test("an invite link lets exactly the invited email sign up", async () => {
  const harness = await createTeamHarness();
  const owner = await ownerWithWorkspace(harness, "owner@acme.test", "Acme");
  const { token } = await invite(harness, owner, "linh@acme.test", "translator", ["vi"]);

  await expect(harness.signUp("other@acme.test", token)).rejects.toThrow(
    "Sign-up is by invitation only",
  );
  await expect(harness.signUp("linh@acme.test", "not-the-token")).rejects.toThrow(
    "Sign-up is by invitation only",
  );
  await expect(harness.signUp("linh@acme.test", token)).resolves.toBeInstanceOf(Headers);
});

test("accepting an invitation gives the role and languages chosen by the owner", async () => {
  const harness = await createTeamHarness();
  const owner = await ownerWithWorkspace(harness, "owner@acme.test", "Acme");
  const { token, emailed } = await invite(harness, owner, "linh@acme.test", "translator", [
    "vi",
    "ja",
  ]);
  const headers = await harness.signUp("linh@acme.test", token);
  const identity = await resolveIdentity(harness, headers);

  await acceptInvite(
    harness.deps,
    headers,
    authorize("invitation.accept", identity).user,
    token,
    now(),
  );

  const joined = await resolveIdentity(harness, headers);
  expect(joined?.membership).toMatchObject({
    workspaceId: owner.workspaceId,
    role: "translator",
    languages: ["ja", "vi"],
  });
  expect(() => authorize("member.invite", joined)).toThrow("Your role (translator)");
  expect(emailed).toBe(true);
  await harness.settled();
  expect(harness.sent).toHaveLength(1);
  expect(harness.sent[0]).toMatchObject({ to: "linh@acme.test" });
  expect(harness.sent[0]?.text).toContain(`http://tessera.test/invite/${token}`);
});

test("accepting twice, or twice at once, leaves one membership", async () => {
  const harness = await createTeamHarness();
  const owner = await ownerWithWorkspace(harness, "owner@acme.test", "Acme");
  const { token } = await invite(harness, owner, "linh@acme.test", "translator", ["vi"]);
  const headers = await harness.signUp("linh@acme.test", token);
  const user = authorize("invitation.accept", await resolveIdentity(harness, headers)).user;

  await Promise.all([
    acceptInvite(harness.deps, headers, user, token, now()),
    acceptInvite(harness.deps, headers, user, token, now()),
  ]);
  await acceptInvite(harness.deps, headers, user, token, now());

  const members = await listMembers(harness.db, owner.workspaceId);
  expect(members.map((entry) => entry.email)).toEqual(["owner@acme.test", "linh@acme.test"]);
  expect(members[1]?.languages).toEqual(["vi"]);
  expect(await describeInvite(harness.deps, token, now())).toMatchObject({ state: "accepted" });
});

test("an invite link works without a mailer and is stored only as a hash", async () => {
  const harness = await createTeamHarness({}, false);
  const owner = await ownerWithWorkspace(harness, "owner@acme.test", "Acme");

  const { token, emailed } = await invite(harness, owner, "dev@acme.test", "developer", []);

  expect(emailed).toBe(false);
  const links = await harness.db.select().from(inviteLink);
  const invitations = await harness.db.select().from(invitation);
  expect(JSON.stringify([links, invitations])).not.toContain(token);
  expect(await describeInvite(harness.deps, token, now())).toEqual({
    workspaceId: owner.workspaceId,
    workspaceName: "Acme",
    email: "dev@acme.test",
    role: "developer",
    languages: [],
    state: "pending",
  });
});

test("a renewed link replaces the old one, and a canceled invitation cannot be accepted", async () => {
  const harness = await createTeamHarness();
  const owner = await ownerWithWorkspace(harness, "owner@acme.test", "Acme");
  const first = await invite(harness, owner, "linh@acme.test", "translator", ["vi"]);
  const [pending] = await listPendingInvitations(harness.db, owner.workspaceId, now());
  if (!pending) throw new Error("expected one pending invitation");

  const renewed = await renewInviteLink(harness.deps, owner.actor, pending.invitationId);
  const renewedToken = harness.tokenOf(renewed.link);

  expect(await describeInvite(harness.deps, first.token, now())).toBeNull();
  expect(await describeInvite(harness.deps, renewedToken, now())).toMatchObject({
    state: "pending",
    languages: ["vi"],
  });

  await cancelInvitation(harness.deps, owner.headers, owner.actor, pending.invitationId);
  const headers = await harness.signIn("owner@acme.test");
  expect(await listPendingInvitations(harness.db, owner.workspaceId, now())).toEqual([]);
  expect(await describeInvite(harness.deps, renewedToken, now())).toMatchObject({
    state: "canceled",
  });
  await expect(harness.signUp("linh@acme.test", renewedToken)).rejects.toThrow(
    "Sign-up is by invitation only",
  );
  expect(headers).toBeInstanceOf(Headers);
});

test("an invitation cannot be accepted by a different signed-in email", async () => {
  const harness = await createTeamHarness({ signupAllowlist: ["mallory@else.test"] });
  const owner = await ownerWithWorkspace(harness, "owner@acme.test", "Acme");
  const { token } = await invite(harness, owner, "linh@acme.test", "translator", ["vi"]);
  const headers = await harness.signUp("mallory@else.test");
  const user = authorize("invitation.accept", await resolveIdentity(harness, headers)).user;

  await expect(acceptInvite(harness.deps, headers, user, token, now())).rejects.toThrow(
    "This invitation is for linh@acme.test",
  );
  expect(await listMembers(harness.db, owner.workspaceId)).toHaveLength(1);
});

test("a member of one workspace cannot read or enter another workspace", async () => {
  const harness = await createTeamHarness({ signupAllowlist: ["boss@beta.test"] });
  const acme = await ownerWithWorkspace(harness, "owner@acme.test", "Acme");
  const beta = await ownerWithWorkspace(harness, "boss@beta.test", "Beta");

  expect((await listMembers(harness.db, acme.workspaceId)).map((entry) => entry.email)).toEqual([
    "owner@acme.test",
  ]);
  expect(await listWorkspacesOf(harness.db, acme.actor.user.id)).toEqual([
    { id: acme.workspaceId, name: "Acme", role: "owner" },
  ]);
  await expect(
    switchWorkspace(harness.deps, acme.headers, acme.actor.user, beta.workspaceId),
  ).rejects.toThrow("You are not a member of that workspace.");
  const [betaMember] = await listMembers(harness.db, beta.workspaceId);
  if (!betaMember) throw new Error("expected the Beta owner");
  await expect(
    removeMember(harness.deps, acme.headers, acme.actor, betaMember.memberId),
  ).rejects.toThrow("That member does not exist in this workspace.");
  await expect(
    updateMember(harness.deps, acme.headers, acme.actor, {
      memberId: betaMember.memberId,
      role: "translator",
      languages: [],
      projects: null,
    }),
  ).rejects.toThrow("That member does not exist in this workspace.");
  expect(await listMembers(harness.db, beta.workspaceId)).toHaveLength(1);
});

test("an owner changes a member's role and languages, then removes the member", async () => {
  const harness = await createTeamHarness();
  const owner = await ownerWithWorkspace(harness, "owner@acme.test", "Acme");
  const { token } = await invite(harness, owner, "linh@acme.test", "translator", ["vi"]);
  const headers = await harness.signUp("linh@acme.test", token);
  const user = authorize("invitation.accept", await resolveIdentity(harness, headers)).user;
  await acceptInvite(harness.deps, headers, user, token, now());
  const linh = (await listMembers(harness.db, owner.workspaceId))[1];
  if (!linh) throw new Error("expected the invited member");

  await updateMember(harness.deps, owner.headers, owner.actor, {
    memberId: linh.memberId,
    role: "developer",
    languages: ["ja"],
    projects: null,
  });

  expect((await listMembers(harness.db, owner.workspaceId))[1]).toMatchObject({
    role: "developer",
    languages: ["ja"],
  });

  await removeMember(harness.deps, owner.headers, owner.actor, linh.memberId);

  expect(await listMembers(harness.db, owner.workspaceId)).toHaveLength(1);
  expect((await resolveIdentity(harness, headers))?.membership).toBeNull();
  const remaining = await harness.db.select().from(member);
  expect(remaining.map((row) => row.id)).not.toContain(linh.memberId);
});

test("a password reset link is emailed, stored hashed, and works once", async () => {
  const harness = await createTeamHarness();
  await harness.signUp("owner@acme.test");

  await harness.auth.api.requestPasswordReset({ body: { email: "owner@acme.test" } });
  await harness.auth.api.requestPasswordReset({ body: { email: "nobody@acme.test" } });
  await harness.settled();

  expect(harness.sent).toHaveLength(1);
  const link = harness.sent[0]?.text.match(/http:\/\/tessera\.test\/reset-password\/(\S+)/);
  const token = link?.[1] ?? "";
  expect(token).not.toBe("");
  expect(JSON.stringify(await harness.db.select().from(verification))).not.toContain(token);

  await harness.auth.api.resetPassword({ body: { token, newPassword: "a brand new passphrase" } });

  await expect(harness.signIn("owner@acme.test")).rejects.toThrow();
  await expect(harness.signIn("owner@acme.test", "a brand new passphrase")).resolves.toBeInstanceOf(
    Headers,
  );
  await expect(
    harness.auth.api.resetPassword({ body: { token, newPassword: "yet another passphrase" } }),
  ).rejects.toThrow();
});

test("a plan has room for its seats only, open invitations included", async () => {
  const harness = await createTeamHarness();
  sellPlans(harness.db);
  const owner = await ownerWithWorkspace(harness, "owner@acme.test", "Acme");
  const { token } = await invite(harness, owner, "linh@acme.test", "translator", ["vi"]);
  await expect(invite(harness, owner, "nam@acme.test", "translator", ["vi"])).rejects.toMatchObject(
    {
      status: 402,
      message: "Your plan has room for 2 people, open invitations included.",
    },
  );
  const again = await invite(harness, owner, "Linh@acme.test", "translator", ["vi"]);

  await harness.db.update(workspacePlan).set({ seatLimit: 1 });
  const headers = await harness.signUp("linh@acme.test", again.token);
  const user = authorize("invitation.accept", await resolveIdentity(harness, headers)).user;
  const join = () => acceptInvite(harness.deps, headers, user, again.token, now());
  await expect(join()).rejects.toMatchObject({ status: 402 });
  expect(await listMembers(harness.db, owner.workspaceId)).toHaveLength(1);

  await harness.db.update(workspacePlan).set({ seatLimit: 2 });
  await join();
  expect(await listMembers(harness.db, owner.workspaceId)).toHaveLength(2);
  expect(token).not.toBe("");
});
