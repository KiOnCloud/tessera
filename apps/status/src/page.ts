import { escapeHtml } from "../../web/src/server/html";
import { BRAND_MARK } from "../../web/src/server/site/brand-mark";
import type { ServiceId, StatusEnv } from "./checks";
import { type Facts, type Outage, type ServiceFacts, shareOfGood } from "./facts";
import { LANGUAGES, type Language, TEXTS } from "./texts";

const SHOWN_OUTAGES = 10;
const MINUTES_IN_DAY = 1440;

type Look = "good" | "bad" | "late" | "unknown";
type Now = { look: Look; title: string; note: string };

const SIGNS: Record<Look, string> = {
  good: '<path d="m6 12.5 4 4 8-9"/>',
  bad: '<path d="M12 6v7M12 17.5v.01"/>',
  late: '<path d="M12 7v5l3.5 2"/>',
  unknown: '<path d="M7 12h10"/>',
};

export const pathOf = (language: Language) => (language === "en" ? "/" : `/${language}`);

const isoOf = (at: number) => new Date(at * 1000).toISOString();
const clockOf = (at: number) => isoOf(at).slice(11, 16);

function dateOf(language: Language, at: number): string {
  return new Intl.DateTimeFormat(language === "en" ? "en-GB" : language, {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(at * 1000);
}

export function lengthOf(language: Language, seconds: number): string {
  const { units } = TEXTS[language];
  if (seconds < 60) return units.second(Math.max(1, Math.floor(seconds)));
  const minutes = Math.floor(seconds / 60);
  const days = Math.floor(minutes / MINUTES_IN_DAY);
  const hours = Math.floor((minutes % MINUTES_IN_DAY) / 60);
  const parts =
    days > 0
      ? [days, hours].map(
          (count, index) => ({ count, unit: index === 0 ? "day" : "hour" }) as const,
        )
      : [hours, minutes % 60].map(
          (count, index) => ({ count, unit: index === 0 ? "hour" : "minute" }) as const,
        );
  return parts
    .filter(({ count }) => count > 0)
    .map(({ count, unit }) => units[unit](count))
    .join(" ");
}

export function shareText(language: Language, share: number | null): string {
  if (share === null) return TEXTS[language].noData;
  const digits = share === 100 || share === 0 ? 0 : 2;
  return `${share.toLocaleString(language, { minimumFractionDigits: digits })}%`;
}

const namesOf = (language: Language, services: readonly ServiceId[]) =>
  services.map((id) => TEXTS[language].services[id]).join("; ");

export function nowOf(language: Language, facts: Facts | null, now: number): Now {
  const texts = TEXTS[language];
  if (facts === null) return { look: "unknown", title: texts.unknown, note: texts.unknownNote };
  if (facts.checkedAt === null) return { look: "late", title: texts.fresh, note: texts.freshNote };
  const note = texts.checked(lengthOf(language, now - facts.checkedAt));
  if (facts.state === "late") return { look: "late", title: texts.late, note };
  if (facts.state === "good") return { look: "good", title: texts.good, note };
  const down = facts.services.filter(({ isUp }) => isUp === false).map(({ id }) => id);
  const isEverything = down.length === facts.services.length;
  return {
    look: "bad",
    title: isEverything ? texts.allDown : texts.down(namesOf(language, down)),
    note,
  };
}

export function daysText(language: Language, { days }: Pick<ServiceFacts, "days">): string {
  const texts = TEXTS[language];
  const checked = days.filter(({ checks }) => checks > 0);
  if (checked.length === 0) return texts.fresh;
  const bad = checked.filter(({ failed }) => failed > 0);
  if (bad.length === 0) return texts.noFailures(checked.length);
  return texts.failures(
    bad
      .map(({ day, checks, failed }) => {
        const share = shareText(language, shareOfGood(checks, failed));
        return `${dateOf(language, Date.parse(day) / 1000)} (${share})`;
      })
      .join(", "),
  );
}

export function outageText(
  language: Language,
  { service, startedAt, endedAt }: Outage,
  checkedAt: number,
): { title: string; when: string } {
  const texts = TEXTS[language];
  const name = texts.services[service];
  const momentOf = (at: number) => `${dateOf(language, at)}, ${clockOf(at)}`;
  const length = lengthOf(language, Math.max(60, (endedAt ?? checkedAt) - startedAt));
  if (endedAt === null) {
    return { title: texts.isDown(name, length), when: texts.since(momentOf(startedAt)) };
  }
  const isSameDay = dateOf(language, startedAt) === dateOf(language, endedAt);
  const end = isSameDay ? clockOf(endedAt) : momentOf(endedAt);
  return { title: texts.wasDown(name, length), when: texts.between(momentOf(startedAt), end) };
}

function nowTile({ look, title, note }: Now): string {
  return `<section class="tile now ${look}"><span class="sign"><svg viewBox="0 0 24 24" aria-hidden="true">${SIGNS[look]}</svg></span><div><h1>${escapeHtml(title)}</h1><p>${escapeHtml(note)}</p></div></section>`;
}

function serviceRow(language: Language, service: ServiceFacts): string {
  const bars = service.days.map(({ day, checks, failed }) => {
    const share = shareText(language, shareOfGood(checks, failed));
    const title = `${dateOf(language, Date.parse(day) / 1000)}: ${share}`;
    const look = checks === 0 ? "" : failed > 0 ? ' class="bad"' : ' class="good"';
    return `<i${look} title="${escapeHtml(title)}"></i>`;
  });
  return `<li><h3>${escapeHtml(TEXTS[language].services[service.id])}</h3><div class="days" role="img" aria-label="${escapeHtml(daysText(language, service))}">${bars.join("")}</div><span class="share">${escapeHtml(shareText(language, service.uptime))}</span></li>`;
}

function historyTile(language: Language, { outages, checkedAt }: Facts): string {
  if (checkedAt === null) return "";
  const texts = TEXTS[language];
  const rows = outages.slice(0, SHOWN_OUTAGES).map((outage) => {
    const { title, when } = outageText(language, outage, checkedAt);
    const look = outage.endedAt === null ? ' class="open"' : "";
    return `<li${look}><b>${escapeHtml(title)}</b><span>${escapeHtml(when)}</span></li>`;
  });
  const list =
    rows.length === 0 ? `<p>${texts.quiet}</p>` : `<ul class="past">${rows.join("")}</ul>`;
  const rest =
    outages.length > rows.length
      ? `<p>${texts.older} <a href="/status.json">status.json</a>.</p>`
      : "";
  return `<section class="tile"><h2>${texts.history}</h2>${list}${rest}</section>`;
}

export function statusPage(
  language: Language,
  facts: Facts | null,
  { TARGET, CONTACT }: Pick<StatusEnv, "TARGET" | "CONTACT">,
  now: number,
): string {
  const texts = TEXTS[language];
  const rows = facts?.services.map((service) => serviceRow(language, service)).join("") ?? "";
  const figures =
    facts === null
      ? ""
      : `<section class="tile"><h2>${texts.lastDays}</h2><ul class="services">${rows}</ul></section>${historyTile(language, facts)}`;
  const others = LANGUAGES.filter((other) => other !== language).map(
    (other) =>
      `<a class="button" href="${pathOf(other)}" hreflang="${other}" lang="${other}">${texts.otherLanguage}</a>`,
  );
  const help =
    CONTACT === ""
      ? ""
      : `<footer><p>${texts.help} <a href="mailto:${escapeHtml(CONTACT)}">${escapeHtml(CONTACT)}</a>.</p></footer>`;
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${texts.title}</title><meta name="description" content="${escapeHtml(texts.about)}"><link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="stylesheet" href="/style.css"><script type="module" src="/renew.js"></script></head><body><header><a class="brand" href="${pathOf(language)}">${BRAND_MARK}${texts.title}</a><nav>${others.join("")}<a class="button" href="${escapeHtml(new URL("/", TARGET).href)}">${texts.app}</a></nav></header><main>${nowTile(nowOf(language, facts, now))}${figures}</main>${help}</body></html>`;
}
