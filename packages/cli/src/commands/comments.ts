import type { ApiThread } from "@tessera/core/api";
import { nameInProject } from "@tessera/core/namespaces";
import type { Client } from "../client";
import type { Context } from "../context";

const placeOf = ({ key, namespace, lang }: ApiThread) =>
  `${nameInProject({ namespace, name: key })} (${lang ?? "whole string"})`;

const indented = (text: string, by: string) => text.split("\n").join(`\n${" ".repeat(by.length)}`);

function describe({ id, open, comments, ...thread }: ApiThread): string[] {
  return [
    `${placeOf({ id, open, comments, ...thread })}${open ? "" : ", closed"}`,
    `  thread ${id}`,
    ...comments.map(({ author, text, createdAt }) => {
      const who = author.kind === "key" ? `API key ${author.name}` : "someone";
      const start = `  ${createdAt.slice(0, 10)}  ${who}: `;
      return `${start}${text === "" ? "(deleted)" : indented(text, start)}`;
    }),
  ];
}

export async function listComments(
  context: Context,
  client: Client,
  options: { lang: string | undefined; all: boolean },
): Promise<number> {
  let cursor: string | null = null;
  let shown = 0;
  do {
    const page = await client.comments({ ...options, cursor });
    for (const thread of page.threads) {
      if (shown > 0) context.out("");
      for (const line of describe(thread)) context.out(line);
      shown += 1;
    }
    cursor = page.nextCursor;
  } while (cursor !== null);
  if (shown === 0) context.out(options.all ? "No comments." : "No open comments.");
  return 0;
}

export async function addComment(
  context: Context,
  client: Client,
  about: { key: string; lang: string | undefined; namespace: string | undefined; text: string },
): Promise<number> {
  const { thread } = await client.comment(about);
  context.out(`Commented on ${placeOf(thread)}, thread ${thread.id}.`);
  return 0;
}

export async function answerThread(
  context: Context,
  client: Client,
  answer: { thread: string; text: string },
): Promise<number> {
  const { thread } = await client.comment(answer);
  context.out(`Answered on ${placeOf(thread)}.`);
  return 0;
}

export async function openThread(
  context: Context,
  client: Client,
  threadId: string,
  open: boolean,
): Promise<number> {
  const thread = await client.openThread(threadId, open);
  context.out(`${open ? "Opened" : "Closed"} the thread on ${placeOf(thread)}.`);
  return 0;
}
