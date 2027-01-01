import type { ApiNotification } from "@tessera/core/api";
import { nameInProject } from "@tessera/core/namespaces";
import type { Client } from "../client";
import type { Context } from "../context";

const WHY: Readonly<Record<ApiNotification["kind"], string>> = {
  mention: "mentions you",
  answer: "answers you",
  comment: "asks about a string",
};

function describe({ project, key, namespace, lang, kind, author, ...said }: ApiNotification) {
  const who = author.kind === "key" ? `API key ${author.name}` : "someone";
  const place = `${project}: ${nameInProject({ namespace, name: key })}`;
  return [
    `${said.read ? " " : "*"} ${place} (${lang ?? "whole string"})`,
    `  ${said.createdAt.slice(0, 10)}  ${who} ${WHY[kind]}: ${said.text.replaceAll("\n", "\n    ")}`,
    `  thread ${said.thread}`,
  ];
}

export async function inbox(
  context: Context,
  client: Client,
  options: { all: boolean; read: boolean },
): Promise<number> {
  const { notifications } = await client.inbox();
  const shown = options.all ? notifications : notifications.filter(({ read }) => !read);
  for (const [at, notification] of shown.entries()) {
    if (at > 0) context.out("");
    for (const line of describe(notification)) context.out(line);
  }
  if (shown.length === 0) context.out(options.all ? "Your inbox is empty." : "Nothing new.");
  const latest = shown
    .map(({ createdAt }) => createdAt)
    .sort()
    .at(-1);
  if (options.read && latest !== undefined) await client.markInboxRead(latest);
  return 0;
}
