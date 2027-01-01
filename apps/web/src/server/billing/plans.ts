export const PERIODS = ["month", "year"] as const;
export type Period = (typeof PERIODS)[number];

export type Plan = {
  id: string;
  name: string;
  words: number | null;
  credits: number | null;
  seats: number | "bought" | null;
  month: string | null;
  year: string | null;
};
export type CreditPack = { product: string; credits: number };
export type Plans = { all: readonly Plan[]; free: Plan; packs: readonly CreditPack[] };
export type Limits = {
  wordLimit: number | null;
  creditLimit: number | null;
  seatLimit: number | null;
};

type Fields = Readonly<Record<string, unknown>>;

function readEntries(name: string, value: string): Fields[] {
  const read = (): unknown => {
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  };
  const entries = read();
  const isEntry = (entry: unknown): entry is Fields =>
    typeof entry === "object" && entry !== null && !Array.isArray(entry);
  if (!Array.isArray(entries) || !entries.every(isEntry)) {
    throw new Error(`${name} must be a JSON list of objects`);
  }
  return entries;
}

const isCount = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0;
const isText = (value: unknown): value is string =>
  typeof value === "string" && value.trim() !== "";

function readPlan(entry: Fields): Plan {
  const { id, name, words, credits, seats, month = null, year = null } = entry;
  if (!isText(id) || !isText(name)) {
    throw new Error("each plan in BILLING_PLANS needs an id and a name");
  }
  const limit = (key: string, value: unknown): number | null => {
    if (value === null || isCount(value)) return value;
    throw new Error(
      `BILLING_PLANS: "${key}" of ${id} must be a whole number, or null for no limit`,
    );
  };
  const product = (key: Period, value: unknown): string | null => {
    if (value === null || isText(value)) return value;
    throw new Error(`BILLING_PLANS: "${key}" of ${id} must be the id of a product in Polar`);
  };
  return {
    id,
    name,
    words: limit("words", words),
    credits: limit("credits", credits),
    seats: seats === "bought" ? "bought" : limit("seats", seats),
    month: product("month", month),
    year: product("year", year),
  };
}

function readPack({ product, credits }: Fields): CreditPack {
  if (isText(product) && isCount(credits) && credits > 0) return { product, credits };
  throw new Error("each pack in BILLING_CREDIT_PACKS needs a product and a number of credits");
}

export const isSold = ({ month, year }: Plan): boolean => month !== null || year !== null;

export function readPlans(plans: string | undefined, packs: string | undefined): Plans {
  const all = readEntries("BILLING_PLANS", plans ?? "[]").map(readPlan);
  const [free, ...others] = all.filter((plan) => !isSold(plan));
  if (free === undefined || others.length > 0) {
    throw new Error("BILLING_PLANS needs exactly one plan without a product: the free one");
  }
  if (free.seats === "bought") throw new Error("BILLING_PLANS: the free plan cannot sell seats");
  const sold = readEntries("BILLING_CREDIT_PACKS", packs ?? "[]").map(readPack);
  const names = all.map(({ id }) => id);
  const products = [
    ...all.flatMap(({ month, year }) => [month, year]),
    ...sold.map(({ product }) => product),
  ].filter((product) => product !== null);
  for (const [what, used] of [
    ["plan", names],
    ["product", products],
  ] as const) {
    const twice = used.find((id, at) => used.indexOf(id) !== at);
    if (twice !== undefined)
      throw new Error(`the ${what} ${twice} is used twice in the billing settings`);
  }
  return { all, free, packs: sold };
}

export const limitsOf = (plan: Plan, seatsBought: number | null): Limits => ({
  wordLimit: plan.words,
  creditLimit: plan.credits,
  seatLimit: plan.seats === "bought" ? (seatsBought ?? 1) : plan.seats,
});

export function planSoldAs(
  plans: Plans,
  product: string | null,
): { plan: Plan; period: Period } | null {
  for (const plan of plans.all) {
    for (const period of PERIODS) {
      if (product !== null && plan[period] === product) return { plan, period };
    }
  }
  return null;
}

export function isStepUp(
  plans: Plans,
  from: { plan: Plan; period: Period },
  to: { plan: Plan; period: Period },
): boolean {
  const climb = plans.all.indexOf(to.plan) - plans.all.indexOf(from.plan);
  return climb === 0 ? from.period === "month" && to.period === "year" : climb > 0;
}
