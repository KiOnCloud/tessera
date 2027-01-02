import { createTestStorage } from "tessera:test-db";
import { eq } from "drizzle-orm";
import { describe, expect, test } from "vitest";
import {
  addUser,
  createProjectFixture,
  nothingLeaves,
  withoutAi,
} from "../../../test/project-fixture";
import { openOrClose, readThreads, sayInThread } from "../api-comments";
import { type Access, accessTo, type Role } from "../authz";
import { readStopEmailsToken, stopEmailsToken } from "../comment-emails";
import { comment, job, member, notification, projectAccess, user } from "../db/schema";
import { runDueJobs } from "../jobs/run";
import { work } from "../jobs/work";
import type { Mail } from "../platform";
import { changeComment, removeComment, say, setClosed, type Talk } from "../talk";
import { type Author, listThreads, type Thread } from "./comments";
import {
  claimEmail,
  countUnread,
  countWaitingTexts,
  findCommentAddress,
  listNotifications,
  muteProject,
  readEverything,
  readThread,
  saveEmailSettings,
} from "./notifications";
import { listOpenProjects } from "./projects";
import { createKey, deleteKey, listStrings, saveTranslation } from "./strings";

const START = new Date("2026-03-01T09:00:00.000Z").getTime();
const ORIGIN = "http://tessera.test";
const SECRET = "a secret for tests";
const MINUTE = 60_000;
const MANAGER: Access = { permission: "manage", languages: null };
const TRANSLATOR: Access = { permission: "review", languages: ["vi"] };

async function setUp() {
  const fixture = await createProjectFixture();
  const { db, project, workspaceId } = fixture;
  let time = START;
  const clock = () => new Date(time);
  const join = async (
    name: string,
    role: Role,
    { only = false, verified = true }: { only?: boolean; verified?: boolean } = {},
  ) => {
    const id = await addUser(db, name);
    await db.update(user).set({ emailVerified: verified }).where(eq(user.id, id));
    await db.insert(member).values({
      id: `member-${id}`,
      organizationId: workspaceId,
      userId: id,
      role,
      onlyChosenProjects: only,
      createdAt: clock(),
    });
    return id;
  };
  const olivia = await join("Olivia", "owner");
  const dao = await join("Dao", "developer");
  const linh = await join("Linh Trần", "translator");
  const gus = await join("Gus", "translator", { only: true });
  const key = await createKey(
    db,
    project,
    { name: "cart.pay", sourceText: "Pay", context: null },
    olivia,
    clock(),
  );
  const talk = (by: string | Author): Talk => ({
    db,
    project,
    by: typeof by === "string" ? { kind: "person", id: by } : by,
    emailOrigin: ORIGIN,
    now: clock(),
  });
  const ask = (
    by: string | Author,
    text: string,
    lang: string | null = "vi",
    meant: string[] = [],
  ) => say(talk(by), { text, meant, at: { keyId: key.id, lang } });
  const answer = (by: string | Author, thread: Thread, text: string) =>
    say(talk(by), { text, meant: [], at: { threadId: thread.id } });
  const heard = async (who: string) =>
    (await listNotifications(db, who)).map(({ kind, by, read }) => ({
      kind,
      by: by.name,
      read,
    }));

  const sent: Mail[] = [];
  const mailbox = { broken: false };
  const storage = await createTestStorage();
  const deps = {
    db,
    storage,
    mailer: {
      send: async (mail: Mail) => {
        if (mailbox.broken) throw new Error("the mail server is away");
        sent.push(mail);
      },
    },
    secret: SECRET,
    sendOutbound: nothingLeaves,
    ai: withoutAi,
    clock,
  };
  return {
    ...fixture,
    olivia,
    dao,
    linh,
    gus,
    key,
    talk,
    ask,
    answer,
    heard,
    sent,
    mailbox,
    clock,
    addressOf: (id: string) => `${id}@tessera.test`,
    pass: (ms: number) => {
      time += ms;
    },
    runJobs: () => runDueJobs(deps, work),
  };
}

describe("who hears about a comment", () => {
  test("a question reaches the people who can edit the project, a mention the person named", async () => {
    const { ask, heard, olivia, dao, linh, db } = await setUp();
    const { thread, outside, unclear } = await ask(dao, "Is this a button, @linh trần?");

    expect({ outside, unclear }).toEqual({ outside: [], unclear: [] });
    expect(thread.comments[0]?.parts).toEqual([
      { kind: "text", text: "Is this a button, " },
      { kind: "person", name: "Linh Trần", you: false },
      { kind: "text", text: "?" },
    ]);
    expect(await heard(linh)).toEqual([{ kind: "mention", by: "Dao", read: false }]);
    expect(await heard(olivia)).toEqual([{ kind: "comment", by: "Dao", read: false }]);
    expect(await heard(dao)).toEqual([]);
    expect(await countUnread(db, linh)).toBe(1);
  });

  test("naming someone without access to the project tells nobody and says so", async () => {
    const { ask, heard, dao, gus, db } = await setUp();
    const { thread, outside } = await ask(dao, "@Gus can you look?");

    expect(outside).toEqual(["Gus"]);
    expect(thread.comments[0]?.parts).toEqual([{ kind: "text", text: "@Gus can you look?" }]);
    expect(await heard(gus)).toEqual([]);
    expect(await db.select().from(notification).where(eq(notification.userId, gus))).toEqual([]);
  });

  test("an answer reaches everyone in the thread once, and the person who answers has read it", async () => {
    const { ask, answer, heard, dao, linh, olivia, pass } = await setUp();
    const { thread } = await ask(dao, "@Linh Trần is this right?");
    pass(MINUTE);
    await answer(linh, thread, "Yes, @Dao");
    expect(await heard(dao)).toEqual([{ kind: "mention", by: "Linh Trần", read: false }]);
    expect(await heard(linh)).toEqual([{ kind: "mention", by: "Dao", read: true }]);
    pass(MINUTE);
    await answer(dao, thread, "Thanks");
    expect(await heard(linh)).toEqual([
      { kind: "answer", by: "Dao", read: false },
      { kind: "mention", by: "Dao", read: true },
    ]);
    expect(await heard(olivia)).toEqual([{ kind: "comment", by: "Dao", read: false }]);
  });

  test("the last writer of a translation hears a question about it", async () => {
    const { db, project, key, ask, heard, dao, linh, clock } = await setUp();
    const write = { keyId: key.id, lang: "vi", text: "Trả tiền" };
    await saveTranslation(db, project, write, linh, clock());
    await ask(dao, "Why not Thanh toán?");
    await ask(dao, "And in Japanese?", "ja");
    expect(await heard(linh)).toEqual([{ kind: "comment", by: "Dao", read: false }]);
  });

  test("a muted project, a lost seat and a deleted string go quiet, and come back", async () => {
    const { db, project, ask, heard, dao, linh, key, clock } = await setUp();
    const { commentId } = await ask(dao, "@Linh Trần ?");
    await muteProject(db, linh, project.id, true);
    expect(await heard(linh)).toEqual([]);
    await ask(dao, "@Linh Trần again?");
    await muteProject(db, linh, project.id, false);
    expect(await heard(linh)).toHaveLength(1);

    await db.update(member).set({ onlyChosenProjects: true }).where(eq(member.userId, linh));
    expect(await countUnread(db, linh)).toBe(0);
    expect(await findCommentAddress(db, linh, commentId)).toBeNull();
    await db.insert(projectAccess).values({
      memberId: `member-${linh}`,
      projectId: project.id,
      permission: "view",
    });
    expect(await countUnread(db, linh)).toBe(1);

    await deleteKey(db, project, key.id, null, clock());
    expect(await countUnread(db, linh)).toBe(0);
    await expect(ask(dao, "Hello?")).rejects.toMatchObject({ status: 404 });
  });

  test("a changed comment tells the people it newly names and forgets the others", async () => {
    const { talk, ask, heard, dao, linh, olivia } = await setUp();
    const { commentId } = await ask(dao, "@Linh Trần ?", "vi");
    const changed = await changeComment(talk(dao), { commentId, text: "@Olivia ?", meant: [] });
    expect(changed.thread.comments[0]?.editedAt).not.toBeNull();
    expect(await heard(linh)).toEqual([]);
    expect(await heard(olivia)).toEqual([{ kind: "mention", by: "Dao", read: false }]);
    await expect(
      changeComment(talk(olivia), { commentId, text: "mine now", meant: [] }),
    ).rejects.toMatchObject({ status: 403 });
  });
});

describe("threads", () => {
  test("a thread closes, and an answer opens it again", async () => {
    const { db, project, talk, ask, answer, dao, linh, olivia } = await setUp();
    const { thread } = await ask(dao, "Is this a button?");
    const close = { threadId: thread.id, closed: true };
    const closed = await setClosed(talk(linh), close, TRANSLATOR);
    expect(closed.closedBy).toEqual({ kind: "person", name: "Linh Trần" });
    const counted = async () => (await listStrings(db, project)).rows[0]?.openThreads;
    expect(await counted()).toEqual({});
    await answer(olivia, thread, "One more thing");
    expect(await counted()).toEqual({ vi: 1 });

    const whole = await ask(olivia, "Where is this shown?", null);
    expect(await counted()).toEqual({ vi: 1, "": 1 });
    await expect(
      setClosed(talk(linh), { threadId: whole.thread.id, closed: true }, TRANSLATOR),
    ).rejects.toMatchObject({ status: 403 });
  });

  test("only strings with an open thread in the languages shown pass the filter", async () => {
    const { db, project, talk, ask, olivia, clock } = await setUp();
    await createKey(
      db,
      project,
      { name: "quiet", sourceText: "Quiet", context: null },
      olivia,
      clock(),
    );
    const { thread } = await ask(olivia, "Hm", "ja");
    const found = async (languages: string[]) =>
      (await listStrings(db, project, { comments: "open", languages })).rows.map(
        ({ name }) => name,
      );
    expect(await found(["vi", "ja"])).toEqual(["cart.pay"]);
    expect(await found(["vi"])).toEqual([]);
    await setClosed(talk(olivia), { threadId: thread.id, closed: true }, MANAGER);
    expect(await found(["ja"])).toEqual([]);
  });

  test("a deleted question keeps its answers and goes with the last of them", async () => {
    const { db, project, talk, ask, answer, heard, dao, linh, olivia } = await setUp();
    const { thread } = await ask(dao, "Is this a button, @Linh Trần?");
    const { commentId } = await answer(linh, thread, "Yes");
    await expect(removeComment(talk(linh), thread.id, TRANSLATOR)).rejects.toMatchObject({
      status: 403,
    });
    await removeComment(talk(olivia), thread.id, MANAGER);
    expect(await heard(linh)).toEqual([]);
    const { threads } = await listThreads(db, project, {}, olivia);
    expect(threads[0]?.comments.map(({ parts }) => parts.length)).toEqual([0, 1]);
    await removeComment(talk(linh), commentId, TRANSLATOR);
    expect(await db.select().from(comment)).toEqual([]);
  });

  test("a comment stays when its writer leaves, without their name", async () => {
    const { db, project, ask, dao, linh, olivia } = await setUp();
    await ask(dao, "Ask @Linh Trần");
    await db.delete(user).where(eq(user.id, dao));
    await db.delete(user).where(eq(user.id, linh));
    const { threads } = await listThreads(db, project, {}, olivia);
    expect(threads[0]?.comments[0]).toMatchObject({
      by: { kind: "person", name: null },
      parts: [{ text: "Ask " }, { kind: "person", name: null }],
    });
  });

  test("pages of threads hold each thread once, also when they began at the same time", async () => {
    const { db, project, ask, dao } = await setUp();
    for (const text of ["one", "two", "three", "four", "five"]) await ask(dao, text);
    const seen: string[] = [];
    let cursor = null;
    do {
      const page = await listThreads(db, project, { cursor, limit: 2 }, null);
      seen.push(...page.threads.map(({ id }) => id));
      cursor = page.next;
    } while (cursor !== null);
    expect(new Set(seen).size).toBe(5);
    expect(seen).toHaveLength(5);
  });

  test("an empty comment, an unknown language and too many in an hour are refused", async () => {
    const { ask, dao, pass } = await setUp();
    await expect(ask(dao, " \u0000 ")).rejects.toMatchObject({ status: 400 });
    await expect(ask(dao, "Hi", "fr")).rejects.toMatchObject({ status: 400 });
    for (let count = 0; count < 120; count += 1) await ask(dao, `${count}`);
    await expect(ask(dao, "one more")).rejects.toMatchObject({ status: 429 });
    pass(61 * MINUTE);
    await expect(ask(dao, "one more")).resolves.toBeDefined();
  });
});

describe("reading", () => {
  test("a thread is read as a whole, and everything up to a moment at once", async () => {
    const { db, ask, answer, olivia, dao, linh, pass, clock } = await setUp();
    const first = await ask(dao, "@Olivia one");
    pass(MINUTE);
    await answer(linh, first.thread, "@Olivia two");
    await ask(dao, "@Olivia three");
    expect(await countUnread(db, olivia)).toBe(3);
    await readThread(db, olivia, first.thread.id, clock());
    expect(await countUnread(db, olivia)).toBe(1);
    const seen = clock();
    pass(MINUTE);
    await ask(dao, "@Olivia four");
    await readEverything(db, olivia, seen, clock());
    expect(await countUnread(db, olivia)).toBe(1);
  });

  test("texts waiting are counted in the languages a person works in", async () => {
    const { db, project, key, workspaceId, linh, olivia, clock } = await setUp();
    const write = { keyId: key.id, lang: "vi", text: "Trả" };
    await saveTranslation(db, project, write, olivia, clock());
    const waitingFor = async (role: Role, languages: string[]) => {
      const membership = {
        workspaceId,
        memberId: `member-${linh}`,
        role,
        languages,
        chosenProjects: null,
      };
      expect(accessTo(membership, project.id)).not.toBeNull();
      return countWaitingTexts(db, await listOpenProjects(db, membership));
    };
    expect(await waitingFor("owner", [])).toEqual([
      { slug: project.slug, project: "Demo", missing: 1, review: 1 },
    ]);
    expect(await waitingFor("translator", ["ja"])).toMatchObject([{ missing: 1, review: 0 }]);
    expect(await waitingFor("translator", ["vi"])).toMatchObject([{ missing: 0, review: 1 }]);
  });
});

describe("emails about comments", () => {
  test("mentions and answers of a minute go out in one email, in the person's language", async () => {
    const { db, ask, answer, dao, linh, olivia, sent, pass, runJobs, addressOf } = await setUp();
    await db.update(user).set({ locale: "vi" }).where(eq(user.id, linh));
    const { thread } = await ask(dao, "@Linh Trần <b>this</b>?");
    await answer(dao, thread, "Or @Linh Trần\nthat?");
    await runJobs();
    expect(sent).toEqual([]);
    pass(MINUTE);
    await runJobs();
    expect(sent).toHaveLength(1);
    const [mail] = sent;
    expect(mail?.to).toBe(addressOf(linh));
    expect(mail?.subject).toBe("2 bình luận dành cho bạn trên Tessera");
    expect(mail?.text).toContain("@Linh Trần <b>this</b>?");
    expect(mail?.html).toContain("&lt;b&gt;this&lt;/b&gt;");
    expect(mail?.text).toContain(`${ORIGIN}/n/${thread.id}`);
    expect(mail?.headers?.["List-Unsubscribe"]).toMatch(/^<http:\/\/tessera\.test\/stop-emails\?/);
    expect(sent.some(({ to }) => to === addressOf(olivia))).toBe(false);
    pass(MINUTE);
    await runJobs();
    expect(sent).toHaveLength(1);
  });

  test("no email goes out for what was read, muted, switched off or never proven", async () => {
    const { db, project, ask, olivia, dao, linh, sent, pass, runJobs, clock } = await setUp();
    const { thread } = await ask(dao, "@Linh Trần ?");
    await readThread(db, linh, thread.id, clock());
    pass(MINUTE);
    await runJobs();

    await ask(dao, "@Linh Trần and @Olivia?");
    await muteProject(db, linh, project.id, true);
    await saveEmailSettings(db, olivia, { mentions: false, answers: true });
    pass(MINUTE);
    await runJobs();

    await muteProject(db, linh, project.id, false);
    await db.update(user).set({ emailVerified: false }).where(eq(user.id, linh));
    await ask(dao, "@Linh Trần and @Olivia once more?");
    pass(MINUTE);
    await runJobs();
    expect(sent).toEqual([]);
  });

  test("an email that failed is sent by the next attempt, once", async () => {
    const { db, ask, dao, sent, mailbox, pass, runJobs } = await setUp();
    await ask(dao, "@Linh Trần ?");
    mailbox.broken = true;
    pass(MINUTE);
    await runJobs();
    expect(sent).toEqual([]);
    expect(await db.select().from(job)).toHaveLength(1);
    mailbox.broken = false;
    pass(60 * MINUTE);
    await runJobs();
    pass(60 * MINUTE);
    await runJobs();
    expect(sent).toHaveLength(1);
    expect(await db.select().from(job)).toEqual([]);
  });

  test("two senders at the same time claim each notification once", async () => {
    const { db, ask, dao, linh, pass, clock } = await setUp();
    await ask(dao, "@Linh Trần ?");
    pass(MINUTE);
    const claims = await Promise.all([
      claimEmail(db, linh, clock()),
      claimEmail(db, linh, clock()),
    ]);
    expect(claims.map(({ ids }) => ids.length).sort()).toEqual([0, 1]);
  });

  test("the link that stops emails works for its person only", async () => {
    const token = await stopEmailsToken(SECRET, "person-1");
    expect(await readStopEmailsToken(SECRET, token)).toBe("person-1");
    expect(await readStopEmailsToken(SECRET, token.replace("person-1", "person-2"))).toBeNull();
    expect(await readStopEmailsToken("another secret", token)).toBeNull();
    expect(await readStopEmailsToken(SECRET, "")).toBeNull();
  });
});

describe("comments of an API key", () => {
  const key: Author = { kind: "key", name: "CI" };

  test("a key asks by key name, names nobody and sees no names", async () => {
    const { db, project, talk, answer, heard, linh, olivia } = await setUp();
    const said = await sayInThread(talk(key), {
      key: "cart.pay",
      lang: "vi",
      text: "@Linh Trần ?",
    });
    expect(said.thread.comments).toMatchObject([
      { author: { kind: "key", name: "CI" }, text: "@Linh Trần ?" },
    ]);
    expect(await heard(linh)).toEqual([]);
    expect(await heard(olivia)).toEqual([{ kind: "comment", by: "CI", read: false }]);

    const [thread] = (await listThreads(db, project, {}, null)).threads;
    if (thread === undefined) throw new Error("the thread is gone");
    await answer(olivia, thread, "@Linh Trần knows");
    const { threads, nextCursor } = await readThreads(db, project, new URLSearchParams("lang=vi"));
    expect(nextCursor).toBeNull();
    expect(threads[0]?.comments[1]).toMatchObject({
      author: { kind: "person" },
      text: "@someone knows",
    });
    expect(JSON.stringify(threads[0]?.comments[1])).not.toMatch(/Olivia|Trần/);
  });

  test("a key answers, closes and finds closed threads", async () => {
    const { db, project, talk, ask, dao } = await setUp();
    const { thread } = await ask(dao, "Where is this?", null);
    await sayInThread(talk(key), { thread: thread.id, text: "In the cart" });
    expect(await openOrClose(talk(key), thread.id, { open: false }, MANAGER)).toMatchObject({
      open: false,
    });
    const found = async (query: string) =>
      (await readThreads(db, project, new URLSearchParams(query))).threads.length;
    expect(await found("")).toBe(0);
    expect(await found("state=closed&lang=")).toBe(1);
    expect(await found("state=all&lang=vi")).toBe(0);
    await expect(found("cursor=nonsense")).rejects.toMatchObject({ status: 400 });
    await expect(sayInThread(talk(key), { key: "no.such.key", text: "?" })).rejects.toMatchObject({
      status: 404,
    });
  });
});
