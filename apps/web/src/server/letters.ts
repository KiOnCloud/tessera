import { type Locale, type TextValues, textIn } from "~/i18n/text";
import type { Role } from "./authz";
import type { Mail } from "./platform";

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
  if (typeof line === "string") return `<p>${escapeHtml(line)}</p>`;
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
