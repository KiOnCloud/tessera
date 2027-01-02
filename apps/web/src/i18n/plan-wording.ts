import type { Period } from "~/server/billing/plans";
import type { Price } from "~/server/billing/polar";
import type { Formats } from "./formats";
import type { Translate } from "./text";

type Included = {
  words: number | null;
  credits: number | null;
  seats: number | "bought" | null;
};

export const includedIn = (t: Translate, { words, credits, seats }: Included): string[] => [
  words === null ? t("plan.holds.anyWords") : t("plan.holds.words", { count: words }),
  credits === null ? t("plan.holds.anyCredits") : t("plan.holds.credits", { count: credits }),
  seats === null
    ? t("plan.holds.anySeats")
    : seats === "bought"
      ? t("plan.holds.boughtSeats")
      : t("plan.holds.seats", { count: seats }),
];

export function priceFor(
  t: Translate,
  { money }: Formats,
  period: Period,
  price: Price | null,
): string {
  if (price === null) return t("plan.price.atCheckout");
  const amount = money(price.amount, price.currency);
  return t(price.perSeat ? `plan.price.seat.${period}` : `plan.price.${period}`, { amount });
}
