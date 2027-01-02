import { createTestStorage } from "tessera:test-db";
import { WEBHOOK_EVENTS, type WebhookEventType } from "@tessera/core/webhooks";
import { describe, expect, test } from "vitest";
import { addWorkspace, createProjectFixture, now, withoutAi } from "../../../test/project-fixture";
import { type JobDeps, runDueJobs } from "../jobs/run";
import { RETRY_AFTER_MS, webhookSealer } from "../jobs/send-webhook";
import { work } from "../jobs/work";
import { OutboundFailure } from "../outbound";
import { fromBase64 } from "../seal";
import { say, setClosed, type Talk } from "../talk";
import { applySourceImport, applyTranslationImport } from "./files";
import { changeKeys, changeTiles, undoOperation } from "./operations";
import { createProject } from "./projects";
import { createPublication, goBackTo, publishNow } from "./publications";
import { approveTranslation, createKey, deleteKey, saveTranslation, updateSource } from "./strings";
import { restoreKeys } from "./trash";
import {
  createWebhook,
  deleteWebhook,
  forgetDeliveries,
  listDeliveries,
  listWebhooks,
  MAX_WEBHOOKS,
  sendAgain,
  sendTest,
  updateWebhook,
} from "./webhooks";

const SECRET = "integration-test-secret-not-used-anywhere-else";
const MINUTE = 60_000;
const url = "https://receiver.test/hooks";
const everything = { url, events: WEBHOOK_EVENTS };

type Message = { url: string; headers: Record<string, string>; body: string };
type Answer = number | OutboundFailure;

async function isSigned(secret: string, headers: Record<string, string>, body: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    fromBase64(secret.slice("whsec_".length)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify(
    "HMAC",
    key,
    fromBase64(headers["webhook-signature"]?.replace("v1,", "") ?? ""),
    new TextEncoder().encode(`${headers["webhook-id"]}.${headers["webhook-timestamp"]}.${body}`),
  );
}

async function setUp() {
  const fixture = await createProjectFixture(["vi", "ja"]);
  let time = now.getTime();
  const clock = () => new Date(time);
  const messages: Message[] = [];
  const answers: Answer[] = [];
  const sealer = webhookSealer(SECRET);
  const deps: JobDeps = {
    db: fixture.db,
    storage: await createTestStorage(),
    mailer: null,
    secret: SECRET,
    sendOutbound: async (to, request) => {
      messages.push({ url: to, ...request });
      const answer = answers.shift() ?? 200;
      if (answer instanceof OutboundFailure) throw answer;
      return { status: answer };
    },
    clock,
    ai: withoutAi,
  };
  const { db, project, actorId } = fixture;
  return {
    ...fixture,
    deps,
    sealer,
    clock,
    messages,
    answers,
    pass: (ms: number) => {
      time += ms;
    },
    add: (events: readonly WebhookEventType[] = WEBHOOK_EVENTS, at = url) =>
      createWebhook(db, project, { url: at, events }, sealer, actorId, clock()),
    run: () => runDueJobs(deps, work),
    heard: () => messages.map(({ body }) => JSON.parse(body)),
  };
}

describe("what is announced", () => {
  test("each change to a string is one message with the key and its text", async () => {
    const { db, project, actorId, add, run, heard } = await setUp();
    await add();
    const by = actorId;
    const key = await createKey(db, project, { name: "home.title", sourceText: "Home" }, by, now);
    await updateSource(db, project, { keyId: key.id, sourceText: "Start" }, null, now);
    await updateSource(db, project, { keyId: key.id, sourceText: "Start" }, by, now);
    await saveTranslation(db, project, { keyId: key.id, lang: "vi", text: "Bắt đầu" }, by, now);
    await saveTranslation(db, project, { keyId: key.id, lang: "vi", text: "Bắt đầu" }, by, now);
    await approveTranslation(
      db,
      project,
      { keyId: key.id, lang: "vi" },
      { allowed: true },
      by,
      now,
    );
    await deleteKey(db, project, key.id, by, now);
    await restoreKeys(db, project, [key.id], by, now);
    await restoreKeys(db, project, [key.id], by, now);
    await run();

    const named = { id: key.id, key: "home.title", namespace: "default" };
    const source = { ...named, context: null, maxLength: null };
    const tile = { ...named, lang: "vi", text: "Bắt đầu", origin: "human", stale: false };
    const sent = { timestamp: now.toISOString(), project: project.slug };
    expect(heard()).toHaveLength(6);
    expect(heard()).toEqual(
      expect.arrayContaining([
        { type: "key.created", data: { ...source, sourceText: "Home" }, by: "person", ...sent },
        { type: "key.updated", data: { ...source, sourceText: "Start" }, by: "api", ...sent },
        { type: "translation.updated", data: { ...tile, status: "review" }, by: "person", ...sent },
        {
          type: "translation.updated",
          data: { ...tile, status: "approved" },
          by: "person",
          ...sent,
        },
        { type: "key.deleted", data: named, by: "person", ...sent },
        {
          type: "key.restored",
          data: { keys: [{ key: "home.title", namespace: "default" }] },
          by: "person",
          ...sent,
        },
      ]),
    );
  });

  test("a deleted key that is made again counts as created", async () => {
    const { db, project, actorId, add, run, heard } = await setUp();
    const input = { name: "a", sourceText: "A" };
    const key = await createKey(db, project, input, actorId, now);
    await deleteKey(db, project, key.id, actorId, now);
    await add();
    await createKey(db, project, input, actorId, now);
    await run();
    expect(heard()).toMatchObject([{ type: "key.created", data: { id: key.id } }]);
  });

  test("a change to many strings and its undo are one message each, with what really changed", async () => {
    const { db, project, actorId, add, run, heard } = await setUp();
    const ids: string[] = [];
    for (const name of ["a", "b", "c"]) {
      ids.push((await createKey(db, project, { name, sourceText: name }, actorId, now)).id);
    }
    await add();
    const ref = { id: "copy-1", actorId, now };
    await changeTiles(
      db,
      project,
      { action: "copy-source", selection: { keyIds: ids }, languages: ["vi"], dryRun: false },
      ref,
    );
    await run();
    await saveTranslation(db, project, { keyId: ids[0] ?? "", lang: "vi", text: "x" }, null, now);
    const undo = { actorId, mayUndoOthers: true, mayTranslate: () => true };
    await undoOperation(db, project, ref.id, undo, now);
    await changeKeys(
      db,
      project,
      { action: "delete", selection: { keyIds: ids }, tags: [], dryRun: false },
      { id: "delete-1", actorId: null, now },
    );
    await run();

    expect(heard().filter(({ type }) => type === "bulk.changed")).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          by: "person",
          data: { operation: "copy-1", action: "copy-source", changed: 3 },
        }),
        expect.objectContaining({
          by: "person",
          data: { operation: "copy-1", action: "undo", changed: 2 },
        }),
        expect.objectContaining({
          by: "api",
          data: { operation: "delete-1", action: "delete", changed: 3 },
        }),
      ]),
    );
  });

  test("an import is announced once per language and not when it changes nothing", async () => {
    const { db, project, actorId, add, run, heard } = await setUp();
    await add();
    const en = {
      filename: "en.json",
      data: '{"a":"A","b":"B"}',
      format: "json-flat",
    } as const;
    const vi = { ...en, filename: "vi.json", data: '{"a":"Á"}' };
    const approve = { lang: "vi", status: "approved" } as const;
    for (let round = 0; round < 2; round++) {
      await applySourceImport(db, project, en, { deleteRemoved: false }, actorId, now);
      await applyTranslationImport(db, project, vi, approve, null, now);
    }
    await run();
    const counted = { changed: 0, deleted: 0, namespace: "default" };
    expect(heard().map(({ type, by, data }) => ({ type, by, data }))).toEqual(
      expect.arrayContaining([
        {
          type: "import.completed",
          by: "person",
          data: { ...counted, file: "en.json", lang: "en", added: 2 },
        },
        {
          type: "import.completed",
          by: "api",
          data: { ...counted, file: "vi.json", lang: "vi", added: 1 },
        },
      ]),
    );
    expect(heard()).toHaveLength(2);
  });

  test("comments are announced without the people in them", async () => {
    const { db, project, actorId, add, run, heard } = await setUp();
    const key = await createKey(db, project, { name: "a", sourceText: "A" }, actorId, now);
    await add();
    const by = { kind: "person", id: actorId, name: "Linh" } as const;
    const talk: Talk = { db, project, by, emailOrigin: null, now };
    const { thread } = await say(talk, {
      text: "@Linh look",
      meant: [],
      at: { keyId: key.id, lang: "vi" },
    });
    const access = { permission: "manage", languages: null } as const;
    await setClosed(talk, { threadId: thread.id, closed: true }, access);
    await setClosed(talk, { threadId: thread.id, closed: true }, access);
    await setClosed(talk, { threadId: thread.id, closed: false }, access);
    await run();

    const place = { key: "a", namespace: "default", lang: "vi", thread: thread.id };
    expect(heard()).toHaveLength(3);
    expect(heard()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: "comment.created",
          data: { ...place, comment: thread.id, text: expect.stringContaining("look") },
        }),
        expect.objectContaining({ type: "thread.closed", data: place }),
        expect.objectContaining({ type: "thread.reopened", data: place }),
      ]),
    );
    expect(JSON.stringify(heard())).not.toContain(actorId);
    expect(JSON.stringify(heard())).not.toContain("tessera.test");
  });

  test("an address that shows other texts is announced, also when an earlier version comes back", async () => {
    const { db, project, actorId, deps, add, run, heard } = await setUp();
    const by = { actorId, now };
    await createKey(db, project, { name: "a", sourceText: "A" }, actorId, now);
    await add(["publication.published"]);
    const input = {
      name: "Web",
      format: "json-flat",
      languages: null,
      namespaces: null,
      tags: null,
      onlyApproved: true,
      automatic: true,
    } as const;
    const id = await createPublication(deps, project, input, by);
    await publishNow(deps, project, id, by);
    await createKey(db, project, { name: "b", sourceText: "B" }, actorId, now);
    await publishNow(deps, project, id, { actorId: null, now });
    await goBackTo(db, project, id, 1, by);
    await goBackTo(db, project, id, 1, by);
    await run();

    const first = { id, name: "Web", version: 1, texts: 1, files: 3 };
    expect(heard().map(({ data, by: who }) => ({ ...data, who }))).toEqual(
      expect.arrayContaining([
        { ...first, who: "person" },
        { ...first, version: 2, texts: 2, who: "api" },
      ]),
    );
    expect(heard()).toHaveLength(3);
  });

  test("only active webhooks of this project that want the event hear of it", async () => {
    const { db, project, actorId, workspaceId, sealer, add, run, messages } = await setUp();
    const other = await createProject(
      db,
      {
        workspaceId: await addWorkspace(db, "Other"),
        name: "Other",
        sourceLang: "en",
        fileFormat: "json-flat",
        languages: [],
      },
      now,
    );
    expect(workspaceId).not.toBe("");
    await createWebhook(db, other, everything, sealer, actorId, now);
    await add(["key.deleted"], "https://receiver.test/deleted");
    await add(["key.created"], "https://receiver.test/created");
    const off = await add(["key.created"], "https://receiver.test/off");
    const events = ["key.created"] as const;
    await updateWebhook(db, project, off.id, { url, events, active: false });

    await createKey(db, project, { name: "a", sourceText: "A" }, actorId, now);
    await run();
    expect(messages.map((message) => message.url)).toEqual(["https://receiver.test/created"]);
  });
});

describe("how it is delivered", () => {
  test("a receiver that fails twice gets the same event on the third attempt", async () => {
    const { db, project, actorId, add, run, pass, answers, messages } = await setUp();
    const { id, secret } = await add(["key.created"]);
    answers.push(500, new OutboundFailure("timeout"));
    await createKey(db, project, { name: "a", sourceText: "A" }, actorId, now);

    await run();
    expect(await listDeliveries(db, project, id)).toMatchObject([
      { state: "waiting", attempts: 1, responseStatus: 500, problem: "refused" },
    ]);
    pass(MINUTE - 1);
    await run();
    expect(messages).toHaveLength(1);
    pass(1);
    await run();
    expect(await listDeliveries(db, project, id)).toMatchObject([
      { state: "waiting", attempts: 2, responseStatus: null, problem: "timeout" },
    ]);
    pass(15 * MINUTE);
    await run();
    expect(await listDeliveries(db, project, id)).toMatchObject([
      { state: "delivered", attempts: 3, responseStatus: 200, problem: null },
    ]);
    expect((await listWebhooks(db, project))[0]?.failures).toBe(0);

    expect(messages).toHaveLength(3);
    const ids = new Set(messages.map(({ headers }) => headers["webhook-id"]));
    expect(ids.size).toBe(1);
    expect(new Set(messages.map(({ body }) => body)).size).toBe(1);
    for (const { headers, body } of messages) {
      expect(await isSigned(secret, headers, body)).toBe(true);
      expect(await isSigned(secret, headers, `${body} `)).toBe(false);
    }
    expect(messages[2]?.headers["webhook-timestamp"]).toBe(
      String((now.getTime() + 16 * MINUTE) / 1000),
    );
  });

  test("five attempts within a day, then it is given up and can be sent again by hand", async () => {
    const { db, project, actorId, add, run, pass, answers, messages, clock } = await setUp();
    const { id } = await add(["key.created"]);
    answers.push(500, 500, 500, 500, 500);
    await createKey(db, project, { name: "a", sourceText: "A" }, actorId, now);
    await run();
    for (const wait of RETRY_AFTER_MS) {
      pass(wait);
      await run();
    }
    expect(clock().getTime() - now.getTime()).toBeLessThan(24 * 60 * MINUTE);
    const [failed] = await listDeliveries(db, project, id);
    expect(failed).toMatchObject({ state: "failed", attempts: 5 });
    pass(48 * 60 * MINUTE);
    await run();
    expect(messages).toHaveLength(5);

    await sendAgain(db, project, failed?.id ?? "", clock());
    await expect(sendAgain(db, project, failed?.id ?? "", clock())).rejects.toMatchObject({
      status: 404,
    });
    await run();
    expect(messages).toHaveLength(6);
    expect(messages[5]?.headers["webhook-id"]).toBe(messages[0]?.headers["webhook-id"]);
    expect(await listDeliveries(db, project, id)).toMatchObject([
      { state: "delivered", attempts: 1 },
    ]);
  });

  test("a receiver that is away is asked once in a while, not once per event", async () => {
    const { db, project, actorId, add, run, pass, answers, messages, clock } = await setUp();
    await add(["key.created"]);
    answers.push(...Array<number>(4).fill(503));
    for (const name of ["a", "b", "c", "d", "e", "f", "g", "h"]) {
      await createKey(db, project, { name, sourceText: name }, actorId, clock());
    }
    await run();
    expect(messages).toHaveLength(3);
    pass(MINUTE);
    await run();
    expect(messages).toHaveLength(4);
    pass(60 * MINUTE);
    await run();
    const delivered = new Set(messages.slice(4).map(({ headers }) => headers["webhook-id"]));
    expect(delivered.size).toBe(8);
  });

  test("turning a webhook off drops what still waits, deleting it forgets everything", async () => {
    const { db, project, actorId, add, run, messages } = await setUp();
    const { id } = await add(["key.created"]);
    await createKey(db, project, { name: "a", sourceText: "A" }, actorId, now);
    await updateWebhook(db, project, id, { ...everything, active: false });
    await run();
    expect(messages).toEqual([]);
    expect(await listDeliveries(db, project, id)).toMatchObject([
      { state: "failed", problem: "switched-off", attempts: 0 },
    ]);
    await expect(sendTest(db, project, id, now)).rejects.toMatchObject({ status: 409 });

    await deleteWebhook(db, project, id);
    expect(await listDeliveries(db, project, id)).toEqual([]);
    await expect(deleteWebhook(db, project, id)).rejects.toMatchObject({ status: 404 });
  });

  test("a test message is sent once, even while the webhook is on hold", async () => {
    const { db, project, actorId, add, run, answers, heard } = await setUp();
    const { id } = await add(["key.created"]);
    answers.push(500, 500, 500, 500);
    for (const name of ["a", "b", "c"]) {
      await createKey(db, project, { name, sourceText: name }, actorId, now);
    }
    await run();
    await sendTest(db, project, id, now);
    await run();
    expect(heard().at(-1)).toMatchObject({ type: "webhook.test", project: project.slug });
    const tests = (await listDeliveries(db, project, id)).filter(
      ({ type }) => type === "webhook.test",
    );
    expect(tests).toMatchObject([{ state: "failed", attempts: 1, responseStatus: 500 }]);
  });

  test("a secret that can no longer be read stops the delivery with that reason", async () => {
    const { db, project, actorId, deps, add, messages } = await setUp();
    const { id } = await add(["key.created"]);
    await createKey(db, project, { name: "a", sourceText: "A" }, actorId, now);
    await runDueJobs({ ...deps, secret: "another secret" }, work);
    expect(messages).toEqual([]);
    expect(await listDeliveries(db, project, id)).toMatchObject([
      { state: "failed", problem: "lost-secret" },
    ]);
  });
});

test("the secret is not stored as it is, and a project has a limited number of webhooks", async () => {
  const { db, project, add } = await setUp();
  const { secret } = await add();
  const stored = await db.query.webhook.findMany();
  expect(JSON.stringify(stored)).not.toContain(secret);
  expect(JSON.stringify(await listWebhooks(db, project))).not.toContain("ealed");
  for (let made = 1; made < MAX_WEBHOOKS; made++) await add();
  await expect(add()).rejects.toMatchObject({ status: 409 });
});

test("deliveries are forgotten after seven days", async () => {
  const { db, project, actorId, add, run, pass, clock } = await setUp();
  const { id } = await add(["key.created"]);
  await createKey(db, project, { name: "a", sourceText: "A" }, actorId, now);
  await run();
  pass(7 * 24 * 60 * MINUTE);
  await forgetDeliveries(db, clock());
  expect(await listDeliveries(db, project, id)).toHaveLength(1);
  pass(1);
  await forgetDeliveries(db, clock());
  expect(await listDeliveries(db, project, id)).toEqual([]);
});

test("another project cannot see or use a webhook", async () => {
  const { db, project, add } = await setUp();
  const { id } = await add();
  const foreign = { ...project, id: "other" };
  expect(await listDeliveries(db, foreign, id)).toEqual([]);
  await expect(deleteWebhook(db, foreign, id)).rejects.toMatchObject({ status: 404 });
  await expect(sendTest(db, foreign, id, now)).rejects.toMatchObject({ status: 404 });
  expect(await listWebhooks(db, project)).toHaveLength(1);
});
