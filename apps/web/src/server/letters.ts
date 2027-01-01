import { type Locale, type TextValues, textIn } from "~/i18n/text";
import type { Role } from "./authz";
import type { Mail } from "./platform";
import { type Newcomer, SUMMARY_STEPS, type Summary } from "./repo/guide-emails";
import type { NotificationView } from "./repo/notifications";
import { speakerName, spokenText } from "./speech";

type Line = string | { url: string; label?: string } | { code: string };

const escapeHtml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

function asText(line: Line): string {
  if (typeof line === "string") return line;
  return "code" in line ? line.code : line.url;
}

function asHtml(line: Line): string {
  if (typeof line === "string") return `<p style="white-space:pre-wrap">${escapeHtml(line)}</p>`;
  if ("code" in line) {
    return `<p style="font-size:28px;letter-spacing:4px"><strong>${escapeHtml(line.code)}</strong></p>`;
  }
  const url = escapeHtml(line.url);
  return `<p><a href="${url}">${line.label === undefined ? url : escapeHtml(line.label)}</a></p>`;
}

const letter = (to: string, subject: string, lines: readonly Line[]): Mail => ({
  to,
  subject,
  text: lines.map(asText).join("\n\n"),
  html: lines.map(asHtml).join(""),
});

export function resetLetter(locale: Locale, to: string, url: string): Mail {
  const t = textIn(locale);
  return letter(to, t("email.reset.subject"), [
    t("email.reset.open"),
    { url },
    t("email.reset.ignore"),
  ]);
}

export function codeLetter(locale: Locale, to: string, code: string): Mail {
  const t = textIn(locale);
  return letter(to, t("email.code.subject", { code }), [
    t("email.code.enter"),
    { code },
    t("email.code.expires"),
    t("email.code.ignore"),
  ]);
}

export function inviteLetter(
  locale: Locale,
  invitation: { to: string; inviter: string; workspace: string; role: Role; url: string },
): Mail {
  const t = textIn(locale);
  const values: TextValues = { name: invitation.inviter, workspace: invitation.workspace };
  return letter(invitation.to, t("email.invite.subject", values), [
    t("email.invite.lead", { ...values, role: { key: `roleName.${invitation.role}` } }),
    { url: invitation.url, label: t("email.invite.accept") },
    t("email.invite.expires"),
  ]);
}

const SUBJECT_NAME_LENGTH = 60;

const shortened = (text: string, length: number) =>
  text.length > length ? `${text.slice(0, length - 1).trimEnd()}…` : text;

export function commentsLetter(
  locale: Locale,
  to: string,
  news: readonly NotificationView[],
  origin: string,
  stopUrl: string,
): Mail {
  const t = textIn(locale);
  const valuesOf = ({ by, key, project }: NotificationView) => ({
    name: shortened(speakerName(t, by), SUBJECT_NAME_LENGTH),
    key: shortened(key, SUBJECT_NAME_LENGTH),
    project: shortened(project, SUBJECT_NAME_LENGTH),
  });
  const [first] = news;
  const subject =
    news.length > 1 || first === undefined
      ? t("email.comments.subjectMany", { count: news.length })
      : t(
          first.kind === "mention"
            ? "email.comments.subjectMention"
            : "email.comments.subjectAnswer",
          valuesOf(first),
        );
  const lines = news.flatMap((entry): Line[] => [
    t(
      entry.kind === "mention" ? "email.comments.mention" : "email.comments.answer",
      valuesOf(entry),
    ),
    spokenText(t, entry.parts),
    { url: `${origin}/n/${entry.commentId}`, label: t("email.comments.open") },
  ]);
  return {
    ...letter(to, subject, [...lines, { url: stopUrl, label: t("email.comments.stop") }]),
    headers: { "List-Unsubscribe": `<${stopUrl}>` },
  };
}

export function guideLetter(
  { email, locale, kind, texts }: Newcomer,
  { url, stopUrl }: { url: string; stopUrl: string },
): Mail {
  const t = textIn(locale);
  const count = { count: texts };
  const [subject, ...lines]: [string, ...Line[]] =
    kind === "start"
      ? [
          t("email.guide.start.subject"),
          t("email.guide.start.lead"),
          t("email.guide.start.file"),
          { url, label: t("email.guide.start.open") },
          t("email.guide.start.cli"),
        ]
      : [
          t("email.guide.language.subject", count),
          t("email.guide.language.lead", count),
          t("email.guide.language.how"),
          { url, label: t("email.guide.language.open") },
          t("email.guide.language.invite"),
        ];
  return {
    ...letter(email, subject, [
      ...lines,
      t("email.guide.why"),
      { url: stopUrl, label: t("email.guide.stop") },
    ]),
    headers: { "List-Unsubscribe": `<${stopUrl}>` },
  };
}

const signedCount = (count: number) => (count > 0 ? `+${count}` : String(count));

export function summaryLetter(to: string, day: string, summary: Summary): Mail {
  const t = textIn("en");
  const { totals, before, newPeople, guidesSent } = summary;
  const steps = SUMMARY_STEPS.map((step) => {
    const change = before === null ? "" : ` (${signedCount(totals[step] - before[step])})`;
    return `${t(`email.summary.${step}`)}: ${totals[step]}${change}`;
  });
  const people = newPeople.map(({ email, texts }) =>
    t("email.summary.person", { email, count: texts }),
  );
  return letter(to, t("email.summary.subject", { day, count: newPeople.length }), [
    steps.join("\n"),
    t("email.summary.guides", { count: guidesSent }),
    ...(people.length === 0 ? [] : [t("email.summary.newPeople"), people.join("\n")]),
  ]);
}
