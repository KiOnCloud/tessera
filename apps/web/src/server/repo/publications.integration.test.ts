import { createTestStorage } from "tessera:test-db";
import { eq } from "drizzle-orm";
import { describe, expect, test } from "vitest";
import { createProjectFixture, nothingLeaves, now, withoutAi } from "../../../test/project-fixture";
import { job, publication, publicationFile, publicationVersion } from "../db/schema";
import { runDueJobs } from "../jobs/run";
import { work } from "../jobs/work";
import { serveLive } from "../live";
import type { FileStorage } from "../platform/storage";
import { deleteProject, projectFolder } from "./deletion";
import { changeTiles } from "./operations";
import { createProject } from "./projects";
import {
  createPublication,
  deletePublication,
  goBackTo,
  listPublications,
  listVersions,
  MOST_PUBLICATIONS,
  moveToNewAddress,
  NO_TEXTS,
  noteChange,
  type PublicationInput,
  publishNow,
  readPublication,
  SETTLE_MS,
  updatePublication,
  VERSION_DAYS,
  VERSIONS_KEPT,
} from "./publications";
import { approveTranslation, createKey, deleteKey, saveTranslation, updateSource } from "./strings";
import { replaceKeyTags } from "./tags";

const ORIGIN = "https://tessera.test";
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const everything: PublicationInput = {
  name: "Web",
  format: "json-flat",
  languages: null,
  namespaces: null,
  tags: null,
  onlyApproved: true,
  automatic: true,
};

async function setUp(storageOf: (real: FileStorage) => FileStorage = (real) => real) {
  const fixture = await createProjectFixture(["vi"]);
  const { db, project, actorId } = fixture;
  const real = await createTestStorage();
  const files = { db, storage: storageOf(real) };
  let time = now.getTime();
  const clock = () => new Date(time);
  const add = async (name: string, sourceText: string, vi?: string) => {
    const { id } = await createKey(db, project, { name, sourceText }, actorId, clock());
    if (vi !== undefined) await approve(id, vi);
    return id;
  };
  const approve = async (keyId: string, text: string) => {
    await saveTranslation(db, project, { keyId, lang: "vi", text }, actorId, clock());
    await approveTranslation(
      db,
      project,
      { keyId, lang: "vi" },
      { allowed: true },
      actorId,
      clock(),
    );
  };
  const by = () => ({ actorId, now: clock() });
  const run = () =>
    runDueJobs(
      {
        ...files,
        mailer: null,
        secret: undefined,
        sendOutbound: nothingLeaves,
        ai: withoutAi,
        clock,
      },
      work,
    );
  const ask = async (id: string, path: string, init: RequestInit = {}) => {
    const { url } = await readPublication(db, project, id, ORIGIN);
    return serveLive(new Request(`${url}/${path}`, init), {
      db,
      storage: real,
      sharedCache: null,
      afterResponse: () => {},
      allowsRead: async () => true,
      network: null,
    });
  };
  return {
    ...fixture,
    real,
    files,
    clock,
    add,
    approve,
    by,
    run,
    ask,
    pass: (ms: number) => {
      time += ms;
    },
    publish: (input: Partial<PublicationInput> = {}) =>
      createPublication(files, project, { ...everything, ...input }, by()),
    live: async (id: string, lang = "vi"): Promise<unknown> =>
      (await ask(id, `${lang}.json`)).json(),
    state: (id: string) => readPublication(db, project, id, ORIGIN),
    stored: async (id: string) => {
      const rows = await db.select().from(publicationFile);
      const at = `${projectFolder(project.id)}/publications/${id}`;
      const found = await Promise.all(rows.map(({ hash }) => real.get(`${at}/${hash}`)));
      return found.filter((file) => file !== null).length;
    },
    sweep: async () => {
      await db.insert(job).values({
        id: crypto.randomUUID(),
        kind: "publication.sweep",
        payload: {},
        runAt: clock(),
        createdAt: clock(),
      });
      await run();
    },
  };
}

describe("what stands at the address", () => {
  test("is the source and what was approved, with no key for the rest", async () => {
    const { add, publish, live, ask, state, db, project, actorId } = await setUp();
    await add("pay", "Pay", "Trả tiền");
    const draft = await add("cancel", "Cancel");
    await saveTranslation(db, project, { keyId: draft, lang: "vi", text: "Hủy" }, actorId, now);

    const id = await publish();

    expect(await live(id, "en")).toEqual({ cancel: "Cancel", pay: "Pay" });
    expect(await live(id)).toEqual({ pay: "Trả tiền" });
    expect(await state(id)).toMatchObject({ liveVersion: 1, texts: 3, waiting: false });
    expect(await (await ask(id, "index.json")).json()).toMatchObject({
      version: 1,
      sourceLanguage: "en",
      languages: ["en", "vi"],
      files: [{ path: "en.json" }, { path: "vi.json", lang: "vi", namespace: "default" }],
    });
    const everyText = await publish({ name: "Preview", onlyApproved: false });
    expect(await live(everyText)).toEqual({ cancel: "Hủy", pay: "Trả tiền" });
  });

  test("keeps the last approved text when the source changes, until a new one is approved", async () => {
    const { db, project, actorId, add, approve, publish, live, files, by, pass } = await setUp();
    const pay = await add("pay", "Pay", "Trả tiền");
    const id = await publish();

    pass(MINUTE);
    await updateSource(db, project, { keyId: pay, sourceText: "Pay now" }, actorId, by().now);
    await publishNow(files, project, id, by());
    expect(await live(id, "en")).toEqual({ pay: "Pay now" });
    expect(await live(id)).toEqual({ pay: "Trả tiền" });

    pass(MINUTE);
    const edit = { keyId: pay, lang: "vi", text: "Trả ngay" };
    await saveTranslation(db, project, edit, actorId, by().now);
    await publishNow(files, project, id, by());
    expect(await live(id)).toEqual({ pay: "Trả tiền" });

    pass(MINUTE);
    await approve(pay, "Trả ngay");
    await publishNow(files, project, id, by());
    expect(await live(id)).toEqual({ pay: "Trả ngay" });
  });

  test("leaves out a text that someone sent back to review, and a deleted one", async () => {
    const { db, project, actorId, add, publish, live, files, by, pass } = await setUp();
    const pay = await add("pay", "Pay", "Trả tiền");
    const cancel = await add("cancel", "Cancel", "Hủy");
    await add("close", "Close", "Đóng");
    const id = await publish();

    pass(MINUTE);
    await changeTiles(
      db,
      project,
      {
        action: "unapprove",
        selection: { keyIds: [pay] },
        languages: ["vi"],
        dryRun: false,
      },
      { id: crypto.randomUUID(), ...by() },
    );
    await deleteKey(db, project, cancel, actorId, by().now);
    await publishNow(files, project, id, by());

    expect(await live(id)).toEqual({ close: "Đóng" });
    expect(await live(id, "en")).toEqual({ close: "Close", pay: "Pay" });
  });

  test("takes the languages, namespaces and tags that were chosen", async () => {
    const { db, project, actorId, publish, ask } = await setUp();
    const make = async (name: string, tag: string, namespace?: string) => {
      const key = await createKey(db, project, { name, sourceText: name, namespace }, actorId, now);
      await replaceKeyTags(db, project, key.id, [tag]);
    };
    await make("home", "web");
    await make("tap", "ios");
    await make("bill", "web", "shop");

    const id = await publish({ languages: ["en"], tags: "web" });
    const shop = await publish({ name: "Shop", namespaces: ["shop"] });

    expect(await (await ask(id, "en.json")).json()).toEqual({ home: "home" });
    expect(await (await ask(id, "shop/en.json")).json()).toEqual({ bill: "bill" });
    expect((await ask(id, "vi.json")).status).toBe(404);
    expect(await (await ask(shop, "shop/en.json")).json()).toEqual({ bill: "bill" });
    expect((await ask(shop, "en.json")).status).toBe(404);
  });
});

describe("a change", () => {
  test("goes out a few seconds after the last one, in one version", async () => {
    const { db, project, add, publish, live, run, pass, clock, state } = await setUp();
    await add("pay", "Pay", "Trả tiền");
    const id = await publish();

    await add("close", "Close", "Đóng");
    await noteChange(db, project, clock());
    pass(SETTLE_MS - 1000);
    await add("open", "Open", "Mở");
    await noteChange(db, project, clock());
    pass(SETTLE_MS - 1000);
    await run();
    expect(await state(id)).toMatchObject({ liveVersion: 1, waiting: true });
    pass(1000);
    await run();

    expect(await state(id)).toMatchObject({ liveVersion: 2, waiting: false });
    expect(await live(id)).toEqual({ close: "Đóng", open: "Mở", pay: "Trả tiền" });
  });

  test("does not wait longer than 15 seconds for the changes to end", async () => {
    const { db, project, add, publish, run, pass, clock, state } = await setUp();
    await add("pay", "Pay");
    const id = await publish();

    for (let second = 0; second < 16; second += 1) {
      await noteChange(db, project, clock());
      pass(1000);
    }
    await add("close", "Close");
    await run();

    expect(await state(id)).toMatchObject({ liveVersion: 2 });
  });

  test("that was noted but never went out is found within a minute", async () => {
    const { db, project, add, publish, run, pass, clock, state } = await setUp();
    await add("pay", "Pay");
    const id = await publish();
    await add("close", "Close");
    await noteChange(db, project, clock());
    await db.delete(job);
    await db.insert(job).values({
      id: "publication.look",
      kind: "publication.look",
      payload: {},
      runAt: clock(),
      createdAt: clock(),
    });

    await run();
    pass(1000);
    await run();

    expect(await state(id)).toMatchObject({ liveVersion: 2, waiting: false });
  });

  test("waits for a person when the address does not publish by itself", async () => {
    const { db, project, files, by, add, publish, run, pass, clock, state } = await setUp();
    await add("pay", "Pay");
    const id = await publish({ automatic: false });
    await add("close", "Close");
    await noteChange(db, project, clock());
    pass(MINUTE);
    await run();

    expect(await state(id)).toMatchObject({ liveVersion: 1, waiting: true });
    await publishNow(files, project, id, by());
    expect(await state(id)).toMatchObject({ liveVersion: 2, waiting: false });
  });

  test("that changes no text makes no version", async () => {
    const { files, project, by, add, publish, db } = await setUp();
    await add("pay", "Pay");
    const id = await publish();

    await publishNow(files, project, id, by());

    expect(await listVersions(db, project, id)).toHaveLength(1);
  });

  test("that leaves no text at all does not go out by itself", async () => {
    const { db, project, actorId, files, by, add, publish, run, pass, clock, live, state } =
      await setUp();
    const pay = await add("pay", "Pay");
    const id = await publish();
    await deleteKey(db, project, pay, actorId, clock());
    await noteChange(db, project, clock());
    pass(MINUTE);
    await run();

    expect(await state(id)).toMatchObject({ liveVersion: 1, problem: NO_TEXTS });
    expect(await live(id, "en")).toEqual({ pay: "Pay" });
    await publishNow(files, project, id, by());
    expect(await state(id)).toMatchObject({ problem: null, texts: 0 });
  });

  test("of the settings goes out as well", async () => {
    const { db, project, add, publish, run, ask, state, clock } = await setUp();
    await add("pay", "Pay", "Trả tiền");
    const id = await publish();

    await updatePublication(db, project, id, { ...everything, format: "yaml" }, clock());
    await run();

    expect(await (await ask(id, "vi.yaml")).text()).toContain("pay:");
    expect((await ask(id, "vi.json")).status).toBe(404);
    expect(await state(id)).toMatchObject({ format: "yaml", liveVersion: 2 });
  });
});

describe("when publishing goes wrong", () => {
  test("the version before stays whole when a file does not arrive, and the next try succeeds", async () => {
    let left = Number.POSITIVE_INFINITY;
    const { db, project, files, by, add, publish, live, state } = await setUp((real) => ({
      ...real,
      put: async (...given) => {
        left -= 1;
        if (left < 0) throw new Error("the bucket is away");
        await real.put(...given);
      },
    }));
    await add("pay", "Pay", "Trả tiền");
    const id = await publish();
    await add("close", "Close", "Đóng");

    left = 1;
    await expect(publishNow(files, project, id, by())).rejects.toThrow("the bucket is away");
    expect(await live(id, "en")).toEqual({ pay: "Pay" });
    expect(await live(id)).toEqual({ pay: "Trả tiền" });
    expect(await listVersions(db, project, id)).toHaveLength(1);

    left = Number.POSITIVE_INFINITY;
    await publishNow(files, project, id, by());
    expect(await live(id)).toEqual({ close: "Đóng", pay: "Trả tiền" });
    expect(await state(id)).toMatchObject({ liveVersion: 2 });
  });

  test("two people at once make one version of the same texts", async () => {
    const { db, project, files, by, add, publish } = await setUp();
    await add("pay", "Pay");
    const id = await publish();
    await add("close", "Close");

    await Promise.all([publishNow(files, project, id, by()), publishNow(files, project, id, by())]);

    expect((await listVersions(db, project, id)).map(({ number }) => number)).toEqual([2, 1]);
  });

  test("a format that cannot hold the keys says why and keeps the version before", async () => {
    const { db, project, files, by, add, publish, state, clock, live } = await setUp();
    await add("pay", "Pay");
    const id = await publish();
    await add("pay.now", "Pay now");
    await updatePublication(db, project, id, { ...everything, format: "json-nested" }, clock());

    await expect(publishNow(files, project, id, by())).rejects.toMatchObject({ status: 409 });

    expect((await state(id)).problem).toContain("pay");
    expect(await live(id, "en")).toEqual({ pay: "Pay" });
  });
});

describe("going back", () => {
  test("shows the earlier version and holds changes until someone publishes", async () => {
    const { db, project, files, by, add, approve, publish, live, run, pass, clock, state } =
      await setUp();
    const pay = await add("pay", "Pay", "Trả tiền");
    const id = await publish();
    await approve(pay, "Sai rồi");
    await publishNow(files, project, id, by());

    await goBackTo(db, project, id, 1, by());
    expect(await live(id)).toEqual({ pay: "Trả tiền" });

    await add("close", "Close", "Đóng");
    await noteChange(db, project, clock());
    pass(MINUTE);
    await run();
    expect(await live(id)).toEqual({ pay: "Trả tiền" });
    expect(await state(id)).toMatchObject({ liveVersion: 1, latestVersion: 2, waiting: true });

    await publishNow(files, project, id, by());
    expect(await live(id)).toEqual({ close: "Đóng", pay: "Sai rồi" });
    expect(await state(id)).toMatchObject({ liveVersion: 3, latestVersion: 3 });
  });

  test("ends with publishing also when no text changed since", async () => {
    const { db, project, files, by, add, publish, state } = await setUp();
    await add("pay", "Pay");
    const id = await publish();
    await add("close", "Close");
    await publishNow(files, project, id, by());
    await goBackTo(db, project, id, 1, by());

    await publishNow(files, project, id, by());

    expect(await state(id)).toMatchObject({ liveVersion: 2, latestVersion: 2 });
  });

  test("a version that is not kept is refused and nothing stays locked", async () => {
    const { db, project, files, by, add, publish } = await setUp();
    await add("pay", "Pay");
    const id = await publish();

    await expect(goBackTo(db, project, id, 9, by())).rejects.toMatchObject({ status: 404 });
    await publishNow(files, project, id, by());
  });
});

describe("what is kept", () => {
  test("is 50 versions, with the files that they need and no others", async () => {
    const { db, project, files, by, add, approve, publish, pass, sweep, stored, live } =
      await setUp();
    const pay = await add("pay", "Pay", "0");
    const id = await publish();
    for (let round = 1; round <= VERSIONS_KEPT + 1; round += 1) {
      pass(MINUTE);
      await approve(pay, String(round));
      await publishNow(files, project, id, by());
    }
    await goBackTo(db, project, id, 1, by());
    pass(2 * 60 * MINUTE);

    await sweep();

    const numbers = (await listVersions(db, project, id)).map(({ number }) => number);
    expect(numbers).toHaveLength(VERSIONS_KEPT + 1);
    expect(numbers.slice(-2)).toEqual([3, 1]);
    expect(await live(id)).toEqual({ pay: "0" });
    expect(await stored(id)).toBe(VERSIONS_KEPT + 2);
    expect(await db.select().from(publicationFile)).toHaveLength(VERSIONS_KEPT + 2);
  });

  test("is no version that was replaced more than 90 days ago", async () => {
    const { db, project, files, by, add, publish, pass, sweep } = await setUp();
    await add("pay", "Pay");
    const id = await publish();
    await add("close", "Close");
    await publishNow(files, project, id, by());
    pass(VERSION_DAYS * DAY + MINUTE);

    await sweep();

    expect((await listVersions(db, project, id)).map(({ number }) => number)).toEqual([2]);
  });

  test("goes with the publication, and with the project", async () => {
    const { db, project, add, publish, run, stored, ask, clock, pass } = await setUp();
    await add("pay", "Pay");
    const first = await publish();
    const second = await publish({ name: "Phone" });
    const { url } = await readPublication(db, project, first, ORIGIN);

    await deletePublication(db, project, first, clock());
    await run();
    expect(await stored(first)).toBe(0);
    await expect(ask(first, "en.json")).rejects.toMatchObject({ status: 404 });
    expect(url).toMatch(/\/live\/[\w-]{22}$/);

    await deleteProject(db, project, project.name, clock());
    pass(MINUTE);
    await run();
    expect(await db.select().from(publication).where(eq(publication.id, second))).toEqual([]);
    expect(await db.select().from(publicationVersion)).toEqual([]);
  });
});

test("a new address ends the old one at once", async () => {
  const { db, project, add, publish, state, ask } = await setUp();
  await add("pay", "Pay");
  const id = await publish();
  const before = await state(id);

  await moveToNewAddress(db, project, id);

  const after = await state(id);
  expect(after.url).not.toBe(before.url);
  expect((await ask(id, "en.json")).status).toBe(200);
  const old = new Request(`${before.url}/en.json`);
  const answer = await serveLive(old, {
    db,
    storage: await createTestStorage(),
    sharedCache: null,
    afterResponse: () => {},
    allowsRead: async () => true,
    network: null,
  });
  expect(answer.status).toBe(404);
});

test("another project does not reach it, and a project has a limited number", async () => {
  const { db, workspaceId, files, by, add, publish, clock } = await setUp();
  await add("pay", "Pay");
  const id = await publish();
  const other = await createProject(
    db,
    { workspaceId, name: "Other", sourceLang: "en", fileFormat: "json-flat", languages: ["vi"] },
    now,
  );

  expect(await listPublications(db, other, ORIGIN)).toEqual([]);
  for (const refused of [
    () => readPublication(db, other, id, ORIGIN),
    () => listVersions(db, other, id),
    () => publishNow(files, other, id, by()),
    () => goBackTo(db, other, id, 1, by()),
    () => updatePublication(db, other, id, everything, clock()),
    () => moveToNewAddress(db, other, id),
    () => deletePublication(db, other, id, clock()),
  ]) {
    await expect(refused()).rejects.toMatchObject({ status: 404 });
  }
  for (let count = 1; count < MOST_PUBLICATIONS; count += 1) await publish({ name: `${count}` });
  await expect(publish()).rejects.toMatchObject({ status: 409 });
});
