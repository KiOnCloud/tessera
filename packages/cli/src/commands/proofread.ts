import type { Client } from "../client";
import type { Context } from "../context";

const texts = (count: number) => `${count} ${count === 1 ? "translation" : "translations"}`;

export async function proofread(
  context: Context,
  client: Client,
  { lang, yes }: { lang: string | undefined; yes: boolean },
): Promise<void> {
  const languages = lang === undefined ? {} : { languages: [lang] };
  const { left: unread } = await client.proofread({ ...languages, dryRun: true });
  if (unread === 0) {
    context.err("AI has read every translation since it last changed.");
    return;
  }
  if (!yes) {
    context.err(
      `AI has not read ${texts(unread)} for spelling and grammar. Each one counts towards the monthly limit. Add --yes to read them.`,
    );
    return;
  }
  let read = 0;
  let skip = 0;
  let left = unread;
  while (left > 0) {
    const part = await client.proofread({ ...languages, skip });
    read += part.read;
    skip += part.notRead;
    left = part.read + part.notRead === 0 ? 0 : part.left;
    context.err(`Read ${read} of ${texts(unread)}.`);
  }
  if (skip > 0) context.err(`AI would not read ${texts(skip)}.`);
}
