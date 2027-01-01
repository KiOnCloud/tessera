import { stopEmailsToken } from "./comment-emails";
import type { JobHandler } from "./jobs/run";
import { guideLetter, summaryLetter } from "./letters";
import {
  claimGuideEmail,
  claimSummary,
  giveBackSummary,
  listNewcomersToGuide,
  makeSummary,
  type Newcomer,
  noteFirstTexts,
} from "./repo/guide-emails";

const AT_ONCE = 50;
const SUMMARY_FROM_HOUR_UTC = 1;

const pageFor = ({ kind, slug }: Newcomer) => {
  if (slug === null) return "/projects/new";
  return kind === "start" ? `/p/${slug}/files` : `/p/${slug}/strings`;
};

export const sendGuideEmails: JobHandler = async (_, { db, mailer, secret, guides, clock }) => {
  if (!guides || mailer === null || secret === undefined) return "done";
  const { origin, from } = guides;
  await noteFirstTexts(db, clock());
  const newcomers = await listNewcomersToGuide(db, clock(), AT_ONCE);
  for (const newcomer of newcomers) {
    if (!(await claimGuideEmail(db, newcomer, clock()))) continue;
    const token = await stopEmailsToken(secret, newcomer.id);
    const stopUrl = `${origin}/stop-emails?emails=guide&for=${token}`;
    try {
      const url = `${origin}${pageFor(newcomer)}`;
      await mailer.send({ ...guideLetter(newcomer, { url, stopUrl }), from });
    } catch (error) {
      console.error("a guide email failed", error instanceof Error ? error.name : "unknown");
      return "done";
    }
  }
  return newcomers.length === AT_ONCE ? "again" : "done";
};

export const sendSummary: JobHandler = async (_, { db, mailer, guides, clock }) => {
  const now = clock();
  if (!guides?.summaryTo || mailer === null) return "done";
  if (now.getUTCHours() < SUMMARY_FROM_HOUR_UTC) return "done";
  const day = now.toISOString().slice(0, 10);
  if (!(await claimSummary(db, day))) return "done";
  try {
    await mailer.send(summaryLetter(guides.summaryTo, day, await makeSummary(db, day, now)));
  } catch (error) {
    await giveBackSummary(db, day);
    throw error;
  }
  return "done";
};
