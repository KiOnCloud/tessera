import { createTestStorage } from "tessera:test-db";
import { expect, test } from "vitest";
import { addMember, addUser, createProjectFixture, now } from "../../../test/project-fixture";
import {
  type Addressed,
  isShownAfter,
  openAtAddress,
  readPressed,
  requireWebsite,
} from "./on-page";
import { createProject } from "./projects";
import {
  createPublication,
  type PublicationInput,
  readPublication,
  updatePublication,
} from "./publications";
import { approveTranslation, createKey, saveTranslation } from "./strings";
import { replaceKeyTags } from "./tags";
import { addWebsite, listWebsites, MAX_WEBSITES, removeWebsite } from "./websites";

const SHOP = "https://shop.example.org";
const everything: PublicationInput = {
  name: "Web",
  format: "json-flat",
  languages: null,
  namespaces: null,
  tags: null,
  onlyApproved: true,
  automatic: true,
};

async function setUp() {
  const fixture = await createProjectFixture(["vi", "ja"]);
  const { db, project, actorId } = fixture;
  const by = { actorId, now };
  const files = { db, storage: await createTestStorage() };
  const id = await createPublication(files, project, everything, by);
  const { url: at } = await readPublication(db, project, id, "https://tessera.test");
  const pay = await createKey(db, project, { name: "pay", sourceText: "Pay" }, actorId, now);
  const ownerId = await addMember(db, project, "Owner", { role: "owner" });
  return { ...fixture, by, publicationId: id, at, pay, ownerId };
}

test("a website is listed once, and only while it is not removed", async () => {
  const { db, project, by } = await setUp();
  await addWebsite(db, project, SHOP, by);
  await addWebsite(db, project, SHOP, by);
  expect(await listWebsites(db, project)).toEqual([
    { origin: SHOP, createdAt: now.getTime(), createdBy: "Linh" },
  ]);
  await expect(requireWebsite(db, project, SHOP)).resolves.toBeUndefined();
  await expect(requireWebsite(db, project, `${SHOP}:8443`)).rejects.toMatchObject({ status: 403 });
  await removeWebsite(db, project, SHOP);
  await expect(requireWebsite(db, project, SHOP)).rejects.toMatchObject({ status: 403 });
});

test("a website of one project says nothing about another", async () => {
  const { db, project, by } = await setUp();
  const other = await createProject(
    db,
    {
      workspaceId: project.workspaceId,
      name: "Other",
      sourceLang: "en",
      fileFormat: "json-flat",
      languages: ["vi"],
    },
    now,
  );
  await addWebsite(db, project, SHOP, by);
  await expect(requireWebsite(db, other, SHOP)).rejects.toMatchObject({ status: 403 });
});

test("a project holds a limited number of websites", async () => {
  const { db, project, by } = await setUp();
  for (let number = 0; number < MAX_WEBSITES; number += 1) {
    await addWebsite(db, project, `https://s${number}.example.org`, by);
  }
  await addWebsite(db, project, "https://s0.example.org", by);
  await expect(addWebsite(db, project, SHOP, by)).rejects.toMatchObject({ status: 409 });
});

test("an address opens its project for its members, whatever host serves it", async () => {
  const { db, project, at, ownerId } = await setUp();
  const opened = await openAtAddress(db, ownerId, at);
  expect(opened.project.id).toBe(project.id);
  expect(opened.publication.name).toBe("Web");
  const elsewhere = at.replace("tessera.test", "cdn.example.org");
  expect((await openAtAddress(db, ownerId, `${elsewhere}/`)).project.id).toBe(project.id);
});

test("an address that does not exist and one that is not theirs get the same answer", async () => {
  const { db, project, at, ownerId } = await setUp();
  const chosen = await addMember(db, project, "Chosen", { role: "translator", permission: "view" });
  expect((await openAtAddress(db, chosen, at)).access.permission).toBe("view");
  const answerTo = (userId: string, address: string) =>
    openAtAddress(db, userId, address).then(
      () => "opened",
      (error: unknown) => (error instanceof Error ? error.message : ""),
    );
  const nobody = await answerTo(ownerId, `https://tessera.test/live/${"a".repeat(22)}`);
  expect(nobody).toContain("does not exist");
  const stranger = await addUser(db, "Stranger");
  expect(await answerTo(stranger, at)).toBe(nobody);
  expect(await answerTo(ownerId, "https://tessera.test/live/short")).toBe(nobody);
  expect(await answerTo(ownerId, `https://tessera.test/p/${project.slug}`)).toBe(nobody);
});

const publicationOf = async ({ db, ownerId, at }: Awaited<ReturnType<typeof setUp>>) =>
  (await openAtAddress(db, ownerId, at)).publication as Addressed["publication"];

test("pressed strings come in the order of the page, without those that are gone", async () => {
  const { db, project, actorId, pay } = await setUp();
  const inShop = { name: "pay", namespace: "shop", sourceText: "Pay now" };
  const shop = await createKey(db, project, inShop, actorId, now);
  const { strings } = await readPressed(db, project, [
    { namespace: "shop", name: "pay" },
    { namespace: "default", name: "gone'\"" },
    { namespace: "default", name: "pay" },
  ]);
  expect(strings.map(({ id }) => id)).toEqual([shop.id, pay.id]);
});

test("a text shows at once only when the address takes it and sends it out by itself", async () => {
  const setting = await setUp();
  const { db, project, actorId, pay, publicationId } = setting;
  const shows = async (lang: string) =>
    isShownAfter(db, project, await publicationOf(setting), { keyId: pay.id, lang });
  const change = (input: Partial<PublicationInput>) =>
    updatePublication(db, project, publicationId, { ...everything, ...input }, now);

  expect(await shows("en")).toBe(true);
  const vi = { keyId: pay.id, lang: "vi" };
  await saveTranslation(db, project, { ...vi, text: "Trả" }, actorId, now);
  expect(await shows("vi")).toBe(false);
  await change({ onlyApproved: false });
  expect(await shows("vi")).toBe(true);
  await change({});
  await approveTranslation(db, project, vi, { allowed: true }, actorId, now);
  expect(await shows("vi")).toBe(true);

  await change({ automatic: false });
  expect(await shows("vi")).toBe(false);
  await change({ languages: ["ja"] });
  expect(await shows("vi")).toBe(false);
  await change({ namespaces: ["shop"] });
  expect(await shows("vi")).toBe(false);
  await change({ tags: "web" });
  expect(await shows("vi")).toBe(false);
  await replaceKeyTags(db, project, pay.id, ["web"]);
  expect(await shows("vi")).toBe(true);
});
