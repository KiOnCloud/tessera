import type { JobHandler } from "./jobs/run";
import { commentsLetter } from "./letters";
import { countAttempts } from "./repo/attempts";
import { claimEmail, giveBackEmail, listPeopleToEmail } from "./repo/notifications";
import { sameInConstantTime, signText } from "./secret-token";

const DAY_MS = 24 * 60 * 60_000;
const EMAILS_A_DAY = 30;

const signed = (secret: string, userId: string) => signText(secret, `stop-emails:${userId}`);

export async function stopEmailsToken(secret: string, userId: string): Promise<string> {
  return `${userId}.${await signed(secret, userId)}`;
}

export async function readStopEmailsToken(secret: string, token: string): Promise<string | null> {
  const at = token.lastIndexOf(".");
  const userId = token.slice(0, Math.max(at, 0));
  return sameInConstantTime(token.slice(at + 1), await signed(secret, userId)) ? userId : null;
}

export const sendCommentEmails: JobHandler = async (
  { commentId = "", origin = "" },
  { db, mailer, secret, clock },
) => {
  if (mailer === null || secret === undefined) return "done";
  const now = clock();
  let failures = 0;
  for (const person of await listPeopleToEmail(db, commentId, now)) {
    const { ids, notifications } = await claimEmail(db, person.id, now);
    if (notifications.length === 0) continue;
    const limit = { key: `comment-emails:${person.id}`, most: EMAILS_A_DAY, windowMs: DAY_MS };
    if (!(await countAttempts(db, [limit], now))) continue;
    try {
      const stopUrl = `${origin}/stop-emails?for=${await stopEmailsToken(secret, person.id)}`;
      await mailer.send(
        commentsLetter(person.locale, person.email, notifications, origin, stopUrl),
      );
    } catch (error) {
      console.error("a comment email failed", error instanceof Error ? error.name : "unknown");
      await giveBackEmail(db, person.id, ids, now);
      failures++;
    }
  }
  if (failures > 0) throw new Error("some comment emails were not sent");
  return "done";
};
