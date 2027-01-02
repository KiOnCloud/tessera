import { createTestDbBefore } from "tessera:test-db";
import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { addUser, later, now, reloadProject } from "../../../test/project-fixture";
import { createTeamHarness } from "../../../test/team-harness";
import { type Access, accessTo, authorize, requireMember } from "../authz";
import { apiKey, invitation, member, projectAccess } from "../db/schema";
import { resolveIdentity } from "../identity";
import type { Db } from "../platform";
import { acceptInvite, createWorkspace, inviteMember, updateMember } from "../team";
import {
  acceptInvitation,
  type ChosenProjects,
  findMembership,
  type Invite,
  listMembers,
} from "./members";
import { recall, suggestFromMemory } from "./memory";
import {
  createProject,
  listOpenProjects,
  openProject,
  type Project,
  saveMemorySettings,
} from "./projects";
import { approveTranslation, createKey } from "./strings";

const viewer: Access = { permission: "view", languages: null };
const vietnamese: Access = { permission: "translate", languages: ["vi"] };

const addProject = (db: Db, workspaceId: string, name: string, memberId?: string) =>
  createProject(
    db,
    { workspaceId, name, sourceLang: "en", fileFormat: "json-flat", languages: ["vi", "ja"] },
    now,
    memberId,
  );

async function teamWithProjects() {
  const harness = await createTeamHarness();
  const headers = await harness.signUp("owner@acme.test");
  const { workspaceId } = await createWorkspace(harness.deps, headers, "Acme");
  const actor = authorize("member.invite", await resolveIdentity(harness, headers));
  const shop = await addProject(harness.db, workspaceId, "Shop");
  const payroll = await addProject(harness.db, workspaceId, "Payroll");
  const join = async (
    email: string,
    role: "developer" | "translator",
    projects: ChosenProjects,
    languages: string[] = [],
  ) => {
    const { link } = await inviteMember(harness.deps, headers, actor, {
      email,
      role,
      languages,
      projects,
      workspaceName: "Acme",
    });
    const token = harness.tokenOf(link);
    const theirs = await harness.signUp(email, token);
    const { user } = authorize("invitation.accept", await resolveIdentity(harness, theirs));
    await acceptInvite(harness.deps, theirs, user, token, new Date());
    const { membership } = requireMember(await resolveIdentity(harness, theirs));
    return { ...membership, userId: user.id };
  };
  return { ...harness, headers, workspaceId, actor, shop, payroll, join };
}

const names = async (db: Db, membership: Parameters<typeof listOpenProjects>[1]) =>
  (await listOpenProjects(db, membership)).map(({ project }) => project.name);

test("an invitation for chosen projects opens only those, from the first moment", async () => {
  const { db, shop, payroll, join } = await teamWithProjects();

  const linh = await join("linh@acme.test", "translator", { [shop.id]: vietnamese });

  expect(await names(db, linh)).toEqual(["Shop"]);
  expect((await openProject(db, linh, "shop")).access).toEqual(vietnamese);
  await expect(openProject(db, linh, "payroll")).rejects.toMatchObject({
    status: 404,
    message: "This project does not exist in the selected workspace.",
  });
  expect(accessTo(linh, payroll.id)).toBeNull();
});

test("a project made later stays closed, and one they make themselves opens for them", async () => {
  const { db, workspaceId, shop, join } = await teamWithProjects();
  const dao = await join("dao@acme.test", "developer", { [shop.id]: viewer });

  await addProject(db, workspaceId, "Later");
  await addProject(db, workspaceId, "Own", dao.memberId);

  const again = await findMembership(db, dao.userId, workspaceId);
  if (again === null) throw new Error("expected the member");
  expect(await names(db, again)).toEqual(["Own", "Shop"]);
  expect((await openProject(db, again, "own")).access.permission).toBe("manage");
});

test("an owner limits a member, widens them again, and the lists say so", async () => {
  const team = await teamWithProjects();
  const { db, workspaceId, shop, join } = team;
  const linh = await join("linh@acme.test", "translator", null, ["vi"]);
  expect(await names(db, linh)).toEqual(["Payroll", "Shop"]);
  const change = (projects: ChosenProjects) =>
    updateMember(team.deps, team.headers, team.actor, {
      memberId: linh.memberId,
      role: "translator",
      languages: ["vi"],
      projects,
    });

  await change({ [shop.id]: { permission: "edit", languages: ["vi"] } });
  expect((await listMembers(db, workspaceId))[1]?.projects).toEqual({
    [shop.id]: { permission: "edit", languages: null },
  });
  await change({});
  const closed = await findMembership(db, linh.userId, workspaceId);
  expect(closed?.chosenProjects).toEqual({});
  await change(null);
  const opened = await findMembership(db, linh.userId, workspaceId);
  expect(opened).toMatchObject({ chosenProjects: null, languages: ["vi"] });
  expect(await db.select().from(projectAccess)).toEqual([]);

  const other = await createWorkspace(team.deps, team.headers, "Other");
  const foreign = await addProject(db, other.workspaceId, "Foreign");
  await expect(change({ [foreign.id]: viewer })).rejects.toMatchObject({ status: 404 });
});

test("an invitation is accepted whole or not at all, and only once", async () => {
  const { db, workspaceId, shop, actor } = await teamWithProjects();
  const userId = await addUser(db, "Mai");
  const invite: Invite = {
    invitationId: "i1",
    workspaceId,
    workspaceName: "Acme",
    email: "mai@acme.test",
    role: "translator",
    status: "pending",
    expiresAt: later,
    languages: ["vi", "vi"],
    projects: { [shop.id]: vietnamese, gone: viewer },
  };
  const store = (id: string, status: string) =>
    db.insert(invitation).values({
      id,
      organizationId: workspaceId,
      email: invite.email,
      role: invite.role,
      status,
      expiresAt: later,
      createdAt: now,
      inviterId: actor.user.id,
    });
  await store("i0", "canceled");
  await acceptInvitation(db, { ...invite, invitationId: "i0" }, userId, now);
  expect(await findMembership(db, userId, workspaceId)).toBeNull();

  await store("i1", "pending");
  await Promise.all([
    acceptInvitation(db, invite, userId, now),
    acceptInvitation(db, invite, userId, now),
  ]);

  expect(await db.select().from(member).where(eq(member.userId, userId))).toHaveLength(1);
  expect(await findMembership(db, userId, workspaceId)).toMatchObject({
    languages: ["vi"],
    chosenProjects: { [shop.id]: vietnamese },
  });
});

test("memory shared between projects reaches only people who may open both", async () => {
  const { db, shop, payroll, join } = await teamWithProjects();
  const share = async (project: Project) => {
    await saveMemorySettings(db, project, { memoryFill: true, sharesMemory: true });
    return reloadProject(db, project);
  };
  await share(shop);
  const secret = await share(payroll);
  const key = await createKey(db, secret, { name: "raise", sourceText: "Your salary" }, null, now);
  await approveTranslation(
    db,
    secret,
    { keyId: key.id, lang: "vi", text: "Lương của bạn" },
    { allowed: true },
    null,
    now,
  );
  const both = await join("dao@acme.test", "developer", null);
  const one = await join("linh@acme.test", "translator", { [shop.id]: vietnamese });
  const reads = async (membership: typeof both) => {
    const { project } = await openProject(db, membership, "shop");
    const wanted = { hashes: [key.sourceHash], languages: ["vi"] };
    const at = { text: "Your salary", lang: "vi", keyId: "none" };
    return {
      recalled: (await recall(db, project, wanted)).size,
      suggested: (await suggestFromMemory(db, project, at, 5)).length,
    };
  };

  expect(await reads(both)).toEqual({ recalled: 1, suggested: 1 });
  expect(await reads(one)).toEqual({ recalled: 0, suggested: 0 });
});

test("members and keys from before keep every right they had", async () => {
  const older = await createTestDbBefore("0012_");
  await older.run("insert into workspace (id, name, slug, created_at) values ('w', 'W', 'w', 1)");
  await older.run(`insert into user (id, name, email, created_at, updated_at) values
    ('o', 'O', 'o@t.test', 1, 1), ('d', 'D', 'd@t.test', 1, 1), ('t', 'T', 't@t.test', 1, 1)`);
  await older.run(`insert into member (id, workspace_id, user_id, role, created_at) values
    ('mo', 'w', 'o', 'owner', 1), ('md', 'w', 'd', 'developer', 1), ('mt', 'w', 't', 'translator', 1)`);
  await older.run("insert into member_language (member_id, lang) values ('mt', 'vi')");
  await older.run(`insert into project
    (id, workspace_id, name, slug, source_lang, file_format, created_at)
    values ('p', 'w', 'P', 'p', 'en', 'json-flat', 1)`);
  await older.run(`insert into api_key (id, project_id, name, prefix, hash, created_at)
    values ('k', 'p', 'CI', 'tsr_12345678', 'h', 1)`);

  const db = await older.migrate();

  const accessOf = async (userId: string) => {
    const membership = await findMembership(db, userId, "w");
    return membership && (await openProject(db, membership, "p")).access;
  };
  expect(await accessOf("o")).toEqual({ permission: "manage", languages: null });
  expect(await accessOf("d")).toEqual({ permission: "manage", languages: null });
  expect(await accessOf("t")).toEqual({ permission: "review", languages: ["vi"] });
  expect(await db.select().from(apiKey)).toMatchObject([
    { scopes: ["read", "write"], createdBy: null },
  ]);
});
