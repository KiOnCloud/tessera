import { createTestStorage } from "tessera:test-db";
import { expect, test } from "vitest";
import { pictureOf } from "../../../test/picture";
import { createProjectFixture, nothingLeaves, now } from "../../../test/project-fixture";
import { draftCell } from "../ai/draft-cell";
import {
  described,
  partsOf,
  type Recorded,
  refused,
  replay,
  sentDocument,
  stopped,
  translated,
} from "../ai/recorded-claude";
import { usageMonth } from "../ai/usage";
import { readUsage } from "../repo/ai-usage";
import { addScreenshot, listScreenshots, saveShowsScreensToAi } from "../repo/screenshots";
import { createKey, updateSource } from "../repo/strings";
import { type JobDeps, runDueJobs } from "./run";
import { work } from "./work";

const MINUTE = 60_000;
const BATTERY = "Fills the battery of the car. A button.";

type Screen = { limit?: number | null; recorded?: readonly Recorded[]; shows?: boolean };

async function screen({ limit = null, recorded = [], shows = true }: Screen = {}) {
  const fixture = await createProjectFixture(["vi"]);
  const { db, project, actorId, workspaceId } = fixture;
  let time = now.getTime();
  const clock = () => new Date(time);
  await saveShowsScreensToAi(db, project, shows, clock());
  const target = { ...project, showsScreensToAi: shows };
  const { fetch, calls } = replay(recorded);
  const ai = {
    apiKey: "recorded-key",
    baseUrl: "https://claude.test",
    model: "claude-sonnet-5-6",
    monthlyTileLimit: limit,
    secondReaders: [],
  };
  const deps: JobDeps = {
    db,
    storage: await createTestStorage(),
    mailer: null,
    secret: undefined,
    sendOutbound: nothingLeaves,
    clock,
    ai,
    fetch,
  };
  const key = await createKey(
    db,
    target,
    { name: "car.charge", sourceText: "Charge", context: "On the car page" },
    actorId,
    now,
  );
  return {
    ...fixture,
    project: target,
    deps,
    calls,
    keyId: key.id,
    add: (mark = 0, size = 320) =>
      addScreenshot(deps, target, key.id, pictureOf(size, 200, mark), { actorId, now: clock() }),
    run: async (after = 0) => {
      time += after;
      await runDueJobs(deps, { ...work, repeating: {} });
    },
    look: async () => {
      time += 20 * MINUTE;
      await work.handlers["screenshot.look"]?.({}, deps);
      await runDueJobs(deps, { ...work, repeating: {} });
    },
    notes: async () =>
      (await listScreenshots(db, target, key.id)).map(({ description }) => description),
    used: async () => (await readUsage(db, workspaceId, usageMonth(now))).tiles,
    draft: () =>
      draftCell(
        { db, ai, fetch },
        target,
        { keyId: key.id, lang: "vi" },
        { id: actorId, name: "Linh" },
        clock(),
      ),
  };
}

test("a screenshot is read once, counted once, and its note goes into every draft", async () => {
  const { add, run, look, notes, used, calls, draft } = await screen({
    recorded: [described("CHARGE", BATTERY), translated("Sạc")],
  });
  await add();

  await run();
  await look();

  expect(await notes()).toEqual([BATTERY]);
  expect(await used()).toBe(1);
  expect(calls).toHaveLength(1);
  expect(sentDocument(calls[0])).toEqual({
    text: "Charge",
    key: "car.charge",
    note: "On the car page",
  });
  const [picture] = partsOf(calls[0]?.body);
  expect(picture?.source).toEqual({
    type: "base64",
    media_type: "image/png",
    data: Buffer.from(pictureOf().bytes).toString("base64"),
  });
  await draft();
  expect(sentDocument(calls[1])).toMatchObject({ source: "Charge", on_screen: [BATTERY] });
});

test("no screenshot leaves the server and no note is used while it is turned off", async () => {
  const { db, project, add, run, look, calls, draft } = await screen({
    shows: false,
    recorded: [translated("Sạc")],
  });
  await add();

  await run();
  await look();
  expect(calls).toHaveLength(0);
  await draft();
  expect(calls).toHaveLength(1);
  expect(sentDocument(calls[0])).not.toHaveProperty("on_screen");
  await saveShowsScreensToAi(db, project, false, now);
});

test("turning it on reads the screenshots that are there", async () => {
  const { db, project, add, run, notes } = await screen({
    shows: false,
    recorded: [described("Charge", BATTERY)],
  });
  await add();

  await saveShowsScreensToAi(db, project, true, now);
  await run();

  expect(await notes()).toEqual([BATTERY]);
});

test("a note about another text is not believed, and is asked for again when the source changes", async () => {
  const { db, project, actorId, keyId, add, run, look, notes, calls } = await screen({
    recorded: [described("Change", "Gives back money."), described("Change", "Gives back money.")],
  });
  await add();
  await run();
  await look();
  expect(await notes()).toEqual([null]);
  expect(calls).toHaveLength(1);

  await updateSource(db, project, { keyId, sourceText: "Change" }, actorId, now);
  await look();

  expect(await notes()).toEqual(["Gives back money."]);
});

test("at the monthly limit no screenshot is sent", async () => {
  const { add, run, notes, used, calls } = await screen({
    limit: 1,
    recorded: [described("Charge", BATTERY)],
  });
  await add(1);
  await add(2);

  await run();

  expect(calls).toHaveLength(1);
  expect(await used()).toBe(1);
  expect((await notes()).filter(Boolean)).toHaveLength(1);
});

test("a picture that Claude cannot open is given up after three tries and holds up no other", async () => {
  const broken = refused(400, "invalid_request_error");
  const { add, run, notes, used, calls } = await screen({
    recorded: [broken, broken, broken, described("Charge", BATTERY)],
  });
  await add(1);
  await run();
  await add(2);
  await run(MINUTE);

  expect(calls).toHaveLength(4);
  expect((await notes()).filter(Boolean)).toEqual([BATTERY]);
  expect(await used()).toBe(1);
});

test("while Claude is out of reach nothing is used up, and it is tried again later", async () => {
  const down = refused(401, "authentication_error");
  const { add, run, notes, used, calls } = await screen({
    recorded: [down, described("Charge", BATTERY)],
  });
  await add();
  await run();
  await run(MINUTE);
  expect(calls).toHaveLength(1);

  await run(5 * MINUTE);

  expect(await notes()).toEqual([BATTERY]);
  expect(await used()).toBe(1);
});

test("what Claude will not describe stays without a note", async () => {
  const { add, run, look, notes, calls } = await screen({ recorded: [stopped("refusal")] });
  await add();
  await run();
  await look();

  expect(await notes()).toEqual([null]);
  expect(calls).toHaveLength(1);
});

test("a picture that is too large for Claude is kept and not sent", async () => {
  const { add, run, notes, calls } = await screen();
  await add(0, 9000);
  await run();

  expect(await notes()).toEqual([null]);
  expect(calls).toHaveLength(0);
});
