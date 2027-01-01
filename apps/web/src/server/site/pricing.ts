import { formatsIn } from "~/i18n/formats";
import { includedIn, priceFor } from "~/i18n/plan-wording";
import { LOCALES, type Locale, textIn } from "~/i18n/text";
import type { PlanOffer } from "../billing/desk";
import { PERIODS } from "../billing/plans";
import { escapeHtml } from "../html";
import { localPath, pageDocument, type SiteSettings, tagged } from "./document";

const PATH = "/pricing";

export const PRICING_PATHS: readonly string[] = LOCALES.map((locale) => localPath(PATH, locale));

function planCard(locale: Locale, plan: PlanOffer): string {
  const t = textIn(locale);
  const formats = formatsIn(locale);
  const prices = PERIODS.flatMap((period) => {
    const offer = plan.offers[period];
    return offer === undefined ? [] : [priceFor(t, formats, period, offer.price)];
  });
  const shown = prices.length === 0 ? [t("plan.price.free")] : prices;
  const lines = includedIn(t, plan).map((line) => tagged`<li>${line}</li>`);
  return `<section>${tagged`<h2>${plan.name}</h2>`}${shown
    .map((price) => tagged`<p><strong>${price}</strong></p>`)
    .join("")}<ul>${lines.join("")}</ul></section>`;
}

export function answerPricing(request: Request, settings: SiteSettings): Promise<Response> | null {
  const { plans } = settings;
  if (plans === null || (request.method !== "GET" && request.method !== "HEAD")) return null;
  const path = new URL(request.url).pathname.replace(/\/$/, "");
  const locale = LOCALES.find((known) => localPath(PATH, known) === path);
  if (locale === undefined) return null;
  const t = textIn(locale);
  const head = {
    path,
    locale,
    title: t("site.pricing"),
    description: t("site.pricingLead"),
    shareImage: `/site/share-home-${locale}.png`,
    alternates: LOCALES.map((other) => ({ path: localPath(PATH, other), locale: other })),
    hasMarkdown: false,
  };
  return plans().then((offers) => {
    const cards = offers.map((plan) => planCard(locale, plan)).join("");
    const body = `<h1>${escapeHtml(head.title)}</h1><div class="site-intro"><p>${escapeHtml(head.description)}</p></div><div class="site-cards">${cards}</div>`;
    return new Response(pageDocument(head, body, settings), {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, max-age=300",
        "content-security-policy": "frame-ancestors 'none'",
        "referrer-policy": "strict-origin-when-cross-origin",
        "x-content-type-options": "nosniff",
      },
    });
  });
}
