import type { ApiPublication } from "@tessera/core/api";
import type { Client } from "../client";
import { type Context, Failure } from "../context";

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

const stateOf = ({ liveVersion, latestVersion, problem, waiting }: ApiPublication) => {
  if (liveVersion !== latestVersion) return "an earlier version, changes wait";
  if (problem !== null) return `not up to date: ${problem === "empty" ? "no text" : problem}`;
  return waiting ? "changes wait" : "up to date";
};

const lineOf = (publication: ApiPublication) =>
  `${publication.name}  version ${publication.liveVersion}, ${plural(publication.texts, "text")} in ${plural(publication.files.length, "file")}, ${stateOf(publication)}`;

async function chosen(client: Client, name: string | undefined): Promise<ApiPublication[]> {
  const publications = await client.publications();
  if (publications.length === 0) {
    throw new Failure("This project has no published address. Add one on its Publishing page.");
  }
  if (name === undefined) return publications;
  const named = publications.filter((publication) => publication.name === name);
  if (named.length > 0) return named;
  const names = publications.map((publication) => publication.name).join(", ");
  throw new Failure(`There is no published address "${name}". There is: ${names}.`);
}

async function onlyOne(client: Client, name: string | undefined): Promise<ApiPublication> {
  const [only, ...others] = await chosen(client, name);
  if (only === undefined || others.length > 0) {
    throw new Failure("This project has several published addresses. Say which with --name.");
  }
  return only;
}

export async function publish(
  context: Context,
  client: Client,
  name: string | undefined,
): Promise<number> {
  for (const { id } of await chosen(client, name)) {
    const publication = await client.publish(id);
    context.out(`${lineOf(publication)}\n  ${publication.url}`);
  }
  return 0;
}

export async function listPublications(context: Context, client: Client): Promise<number> {
  for (const publication of await chosen(client, undefined)) {
    context.out(`${lineOf(publication)}\n  ${publication.url}`);
  }
  return 0;
}

export async function listVersions(
  context: Context,
  client: Client,
  name: string | undefined,
): Promise<number> {
  const { id } = await onlyOne(client, name);
  for (const { number, live, createdAt, by, texts } of await client.versions(id)) {
    const mark = live ? "  live" : "";
    context.out(`${number}  ${createdAt}  ${plural(texts, "text")}  by ${by}${mark}`);
  }
  return 0;
}

export async function goBack(
  context: Context,
  client: Client,
  { version, name }: { version: number; name: string | undefined },
): Promise<number> {
  const { id } = await onlyOne(client, name);
  context.out(lineOf(await client.goBackTo(id, version)));
  context.out("It stays until someone publishes again.");
  return 0;
}
