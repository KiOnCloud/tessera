import type { Finding } from "./finding";
import { baseLanguage } from "./language-rules";
import type { TextPair, VisibleText } from "./visible-text";

type Link = { text: string; start: number; end: number };

const addressInTag = /https?:\/\/[^\s<>"']+/g;
const mostLinksToMatch = 50;

const findLinks = ({ tokens }: VisibleText): Link[] =>
  tokens.flatMap(({ kind, text, start, end }): Link[] => {
    if (kind === "link") return [{ text, start, end }];
    if (kind !== "tag") return [];
    return [...text.matchAll(addressInTag)].map((match) => ({
      text: match[0],
      start: start + match.index,
      end: start + match.index + match[0].length,
    }));
  });

const addressOf = (link: string) =>
  link
    .replace(/^https?:\/\/(?:www\.)?|^www\./i, "")
    .replace(/\/$/, "")
    .toLowerCase();

const namesOfLanguage = (lang: string): ReadonlySet<string> => {
  const tag = lang.toLowerCase().replaceAll("_", "-");
  return new Set([tag, baseLanguage(lang), tag.replaceAll("-", "")]);
};

function isPageInLanguage(link: string, original: string, names: ReadonlySet<string>): boolean {
  if (addressOf(link) === addressOf(original)) {
    return link.startsWith("http://") === original.startsWith("http://");
  }
  return addressOf(link)
    .split(/[/.?&=#_]/)
    .some((part) => names.has(part));
}

export function checkLinks({ source, target, lang }: TextPair): Finding[] {
  const wanted = findLinks(source);
  const given = findLinks(target);
  if (wanted.length === 0 && given.length === 0) return [];
  const wantedTexts = new Set(wanted.map(({ text }) => text));
  const givenTexts = new Set(given.map(({ text }) => text));
  const names = namesOfLanguage(lang);

  let extra = given.filter(({ text }) => !wantedTexts.has(text));
  const missing = [...wantedTexts].filter((link, index) => {
    if (givenTexts.has(link)) return false;
    const localized =
      index < mostLinksToMatch
        ? extra.find(({ text }) => isPageInLanguage(text, link, names))
        : undefined;
    if (localized === undefined) return true;
    extra = extra.filter(({ text }) => text !== localized.text);
    return false;
  });

  const [onlyMissing] = missing;
  const extraTexts = [...new Set(extra.map(({ text }) => text))];
  const isSameAddress =
    onlyMissing !== undefined &&
    missing.length === 1 &&
    extraTexts.length === 1 &&
    addressOf(onlyMissing) === addressOf(extraTexts[0] ?? "");
  const edits = isSameAddress
    ? extra.map(({ start, end }) => ({ start, end, text: onlyMissing }))
    : undefined;
  return [
    ...missing.map(
      (link): Finding => ({
        check: "links",
        detail: `missing ${link}`,
        problem: `${link} is missing`,
        edits,
      }),
    ),
    ...extraTexts.map(
      (link): Finding => ({
        check: "links",
        detail: `extra ${link}`,
        problem: `${link} is not in the source`,
        edits,
      }),
    ),
  ];
}
