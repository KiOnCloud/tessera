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
  const { notifications: shown, more } = await client.inbox(!options.all);
  for (const [at, notification] of shown.entries()) {
    if (at > 0) context.out("");
    for (const line of describe(notification)) context.out(line);
  }
  if (shown.length === 0) context.out(options.all ? "Your inbox is empty." : "Nothing new.");
  if (more) context.out(`\nThere are older ones. This shows the latest ${shown.length}.`);
  const unread = shown.filter(({ read }) => !read).map(({ comment }) => comment);
  if (options.read && unread.length > 0) await client.markInboxRead(unread);
  return 0;
}
