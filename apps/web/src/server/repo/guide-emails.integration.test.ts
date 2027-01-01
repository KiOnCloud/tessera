import { createTestStorage } from "tessera:test-db";
import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import {
  addMember,
  addUser,
  addWorkspace,
  createProjectFixture,
  nothingLeaves,
  withoutAi,
} from "../../../test/project-fixture";
import { readStopEmailsToken } from "../comment-emails";
import { guideStep, job, member, session, user } from "../db/schema";
import { type GuideSettings, type JobDeps, runDueJobs, scheduleRepeating } from "../jobs/run";
import { workFor } from "../jobs/work";
import type { Mail } from "../platform";
import { readWantsGuide, saveWantsGuide } from "./guide-emails";
import { readEmailSettings } from "./notifications";
import { createProject } from "./projects";
import { createKey, deleteKey, saveTranslation } from "./strings";

const START = new Date("2026-03-01T09:00:00.000Z").getTime();
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const SECRET = "a secret for tests";
const GUIDES: GuideSettings = {
  origin: "http://tessera.test",
  from: "Help <help@tessera.test>",
  summaryTo: undefined,
};

async function setUp(guides: GuideSettings | null = GUIDES) {
  const { db, project, actorId } = await createProjectFixture();
  let time = START;
  let isMailDown = false;
  const sent: Mail[] = [];
  const deps: JobDeps = {
    db,
    storage: await createTestStorage(),
    mailer: {
      send: async (mail) => {
        if (isMailDown) throw new Error("the mail server is down");
        sent.push(mail);
      },
    },
    secret: SECRET,
    sendOutbound: nothingLeaves,
    ai: withoutAi,
    guides,
    clock: () => new Date(time),
  };
  const work = workFor(guides);
  const join = async (name: string, { verified = true, workspaceId = "" } = {}) => {
    const id = await addUser(db, name);
    await db
      .update(user)
      .set({ emailVerified: verified, createdAt: new Date(time) })
      .where(eq(user.id, id));
    const home = workspaceId === "" ? await addWorkspace(db, name) : workspaceId;
    await db.insert(member).values({
      id: `member-${id}`,
      organizationId: home,
      userId: id,
      role: "owner",
      createdAt: new Date(time),
    });
    return { id, email: `${id}@tessera.test`, workspaceId: home };
  };
  const addProject = (workspaceId: string) =>
    createProject(
      db,
      { workspaceId, name: "Shop", sourceLang: "en", fileFormat: "json-flat", languages: ["vi"] },
      new Date(time),
    );
  const addKey = (target: typeof project, name: string, by: string) =>
    createKey(db, target, { name, sourceText: name, context: null }, by, new Date(time));
  return {
    db,
    project,
    actorId,
    deps,
    work,
    sent,
    join,
    addProject,
    addKey,
    breakMail: (isDown: boolean) => {
      isMailDown = isDown;
    },
    pass: async (ms: number) => {
      time += ms;
      await scheduleRepeating(deps, work);
      await runDueJobs(deps, work);
    },
    at: () => new Date(time),
  };
}

test("a newcomer without texts hears once, and once more when the texts wait for a translation", async () => {
  const { sent, join, addProject, addKey, pass } = await setUp();
  const mai = await join("Mai");
  await pass(23 * HOUR);
  expect(sent).toEqual([]);

  await pass(2 * HOUR);
  expect(sent.map(({ to, subject, from }) => [to, subject, from])).toEqual([
    [mai.email, "Your first texts in Tessera", GUIDES.from],
  ]);
  expect(sent[0]?.text).toContain("http://tessera.test/projects/new");

  await pass(3 * DAY);
  expect(sent).toHaveLength(1);

  const shop = await addProject(mai.workspaceId);
  await addKey(shop, "cart.pay", mai.id);
  await pass(HOUR);
  await pass(23 * HOUR);
  expect(sent).toHaveLength(1);
  await pass(HOUR);
  expect(sent).toHaveLength(2);
  expect(sent[1]?.subject).toBe("Your text is ready to translate");
  expect(sent[1]?.text).toContain(`http://tessera.test/p/${shop.slug}/strings`);

  await pass(5 * DAY);
  expect(sent).toHaveLength(2);
});

test("a project made today still has a day to get its first texts", async () => {
  const { sent, join, addProject, pass } = await setUp();
  const mai = await join("Mai");
  await pass(20 * HOUR);
  const shop = await addProject(mai.workspaceId);
  await pass(10 * HOUR);
  expect(sent).toEqual([]);
  await pass(15 * HOUR);
  expect(sent[0]?.text).toContain(`http://tessera.test/p/${shop.slug}/files`);
});

test("nobody hears who has a translation, has an unproven address, was invited, said no or is not new", async () => {
  const { db, project, sent, join, addProject, addKey, pass, at } = await setUp();
  const old = await join("Old");
  await db
    .update(user)
    .set({ createdAt: new Date(START - 20 * DAY) })
    .where(eq(user.id, old.id));
  await join("Unproven", { verified: false });
  const no = await join("No");
  await saveWantsGuide(db, no.id, false);
  const guest = await addMember(db, project, "Guest", { role: "translator" });
  await db.update(user).set({ emailVerified: true }).where(eq(user.id, guest));
  const first = await join("First");
  await pass(HOUR);
  await join("Second owner", { workspaceId: first.workspaceId });
  const shop = await addProject(first.workspaceId);
  const key = await addKey(shop, "cart.pay", first.id);
  await saveTranslation(db, shop, { keyId: key.id, lang: "vi", text: "Trả tiền" }, first.id, at());
  await pass(2 * DAY);
  expect(sent).toEqual([]);

  await deleteKey(db, shop, key.id, first.id, at());
  await pass(2 * DAY);
  expect(sent).toEqual([]);
});

test("the stop link of a guide email names the person, and stopping keeps the emails about comments", async () => {
  const { db, sent, join, pass } = await setUp();
  const mai = await join("Mai");
  await pass(25 * HOUR);
  const link = sent[0]?.headers?.["List-Unsubscribe"]?.slice(1, -1) ?? "";
  expect(sent[0]?.text).toContain(link);
  const token = new URL(link).searchParams.get("for") ?? "";
  expect(new URL(link).searchParams.get("emails")).toBe("guide");
  expect(await readStopEmailsToken(SECRET, token)).toBe(mai.id);

  expect(await readWantsGuide(db, mai.id)).toBe(true);
  await saveWantsGuide(db, mai.id, false);
  expect(await readWantsGuide(db, mai.id)).toBe(false);
  expect(await readEmailSettings(db, mai.id)).toEqual({ mentions: true, answers: true });
});

test("an email that broke off is never sent a second time, and two runs at once send one", async () => {
  const { db, deps, work, sent, join, pass, breakMail } = await setUp();
  const mai = await join("Mai");
  breakMail(true);
  await pass(25 * HOUR);
  breakMail(false);
  await pass(3 * DAY);
  expect(sent).toEqual([]);
  expect(await db.select().from(guideStep).where(eq(guideStep.userId, mai.id))).toHaveLength(1);

  const nam = await join("Nam");
  await pass(0);
  await db.update(job).set({ runAt: new Date(START) });
  const later: JobDeps = { ...deps, clock: () => new Date(START + 6 * DAY) };
  const send = work.handlers["guide.send"];
  await Promise.all([send?.({}, later), send?.({}, later)]);
  expect(sent.map(({ to }) => to)).toEqual([nam.email]);
});

test("without the flag no job for these emails exists", async () => {
  const { db, sent, join, pass } = await setUp(null);
  await join("Mai");
  await pass(3 * DAY);
  const kinds = (await db.select({ kind: job.kind }).from(job)).map(({ kind }) => kind);
  expect(kinds).toContain("trash.purge");
  expect(kinds).not.toContain("guide.send");
  expect(kinds).not.toContain("summary.send");
  expect(sent).toEqual([]);
});

test("the operator gets one summary a day with what changed since the last one", async () => {
  const summaryTo = "operator@tessera.test";
  const { db, sent, join, addProject, addKey, pass, breakMail, at } = await setUp({
    ...GUIDES,
    summaryTo,
  });
  const summaries = () => sent.filter(({ to }) => to === summaryTo);
  const mai = await join("Mai");
  await pass(0);
  expect(summaries()).toHaveLength(1);
  expect(summaries()[0]?.subject).toBe("Tessera on 2026-03-01: 1 new person");
  expect(summaries()[0]?.text).toContain("People: 2\nWith a project: 0\nWith texts: 0");
  await pass(2 * HOUR);
  expect(summaries()).toHaveLength(1);

  const shop = await addProject(mai.workspaceId);
  await addKey(shop, "cart.pay", mai.id);
  await db.insert(session).values({
    id: "later",
    token: "later",
    userId: mai.id,
    expiresAt: new Date(START + 30 * DAY),
    createdAt: new Date(START),
    updatedAt: new Date(START + 13 * HOUR),
  });
  const nam = await join("Nam");
  breakMail(true);
  await pass(15 * HOUR);
  expect(summaries()).toHaveLength(1);
  breakMail(false);
  await pass(HOUR);
  expect(at().toISOString().slice(0, 10)).toBe("2026-03-02");
  expect(summaries()).toHaveLength(2);
  const { text = "" } = summaries()[1] ?? {};
  expect(text).toContain("People: 3 (+1)");
  expect(text).toContain("With texts: 1 (+1)");
  expect(text).toContain("With a translation: 0 (0)");
  expect(text).toContain("Came back later: 1 (+1)");
  expect(text).toContain(`${nam.email}, 0 texts`);
  expect(text).not.toContain("cart.pay");
});
