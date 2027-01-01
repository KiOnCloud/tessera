type NumberOptions = Intl.NumberFormatOptions & { scale?: number };
type DateOptions = Intl.DateTimeFormatOptions;

const NUMBER_TOKENS: Record<string, NumberOptions> = {
  percent: { style: "percent" },
  "compact-short": { notation: "compact" },
  "compact-long": { notation: "compact", compactDisplay: "long" },
  scientific: { notation: "scientific" },
  engineering: { notation: "engineering" },
  "group-off": { useGrouping: false },
  "precision-integer": { maximumFractionDigits: 0 },
  "sign-always": { signDisplay: "always" },
  "sign-except-zero": { signDisplay: "exceptZero" },
  "sign-never": { signDisplay: "never" },
  "sign-accounting": { currencySign: "accounting" },
  "unit-width-narrow": { currencyDisplay: "narrowSymbol", unitDisplay: "narrow" },
  "unit-width-short": { unitDisplay: "short" },
  "unit-width-full-name": { currencyDisplay: "name", unitDisplay: "long" },
  "unit-width-iso-code": { currencyDisplay: "code" },
};
const SHORT_TOKENS: Record<string, string> = {
  "%": "percent",
  "%x100": "percent",
  K: "compact-short",
  KK: "compact-long",
  ",_": "group-off",
  ".": "precision-integer",
  "+!": "sign-always",
  "+?": "sign-except-zero",
  "+_": "sign-never",
  "()": "sign-accounting",
};
const SKELETON = "::";
const NAMED_NUMBERS: Record<string, string> = { integer: ".", percent: "%" };
const MOST_FRACTION_DIGITS = 20;
const MOST_SIGNIFICANT_DIGITS = 21;

function tokenOptions(token: string): NumberOptions {
  const known = NUMBER_TOKENS[SHORT_TOKENS[token] ?? token];
  if (known !== undefined) return known;
  const [stem = "", option] = token.split("/", 2);
  if (option !== undefined) {
    if (stem === "currency") return { style: "currency", currency: option };
    if (stem === "unit") return { style: "unit", unit: option };
    if (stem === "measure-unit") return { style: "unit", unit: option.replace(/^[a-z]+-/, "") };
    if (stem === "scale") return { scale: Number(option) };
  }
  const fraction = /^\.(0*)(#*)([+*]?)$/.exec(token);
  if (fraction !== null) {
    const [, fixed = "", optional = "", open] = fraction;
    const most = open ? MOST_FRACTION_DIGITS : fixed.length + optional.length;
    return { minimumFractionDigits: fixed.length, maximumFractionDigits: most };
  }
  const significant = /^(@+)(#*)([+*]?)$/.exec(token);
  if (significant !== null) {
    const [, fixed = "", optional = "", open] = significant;
    const most = open ? MOST_SIGNIFICANT_DIGITS : fixed.length + optional.length;
    return { minimumSignificantDigits: fixed.length, maximumSignificantDigits: most };
  }
  return /^0+$/.test(token) ? { minimumIntegerDigits: token.length } : {};
}

function numberOptions(style: string): NumberOptions {
  const skeleton = style.startsWith(SKELETON)
    ? style.slice(SKELETON.length)
    : (NAMED_NUMBERS[style] ?? "");
  return Object.assign({}, ...skeleton.trim().split(/\s+/).map(tokenOptions));
}

const DATES: Record<string, string> = {
  short: "yyMd",
  medium: "yMMMd",
  long: "yMMMMd",
  full: "EEEEyMMMMd",
};
const TIMES: Record<string, string> = { short: "jm", medium: "jms", long: "jmsz", full: "jmszzzz" };

const numeric = (count: number) => (count === 2 ? "2-digit" : "numeric");
const named = (count: number) => (count === 4 ? "long" : count === 5 ? "narrow" : "short");

const DATE_LETTERS: Record<string, (count: number) => DateOptions> = {
  G: (count) => ({ era: named(count) }),
  y: (count) => ({ year: numeric(count) }),
  M: (count) => ({ month: count < 3 ? numeric(count) : named(count) }),
  L: (count) => ({ month: count < 3 ? numeric(count) : named(count) }),
  d: (count) => ({ day: numeric(count) }),
  E: (count) => ({ weekday: named(count) }),
  j: (count) => ({ hour: numeric(count) }),
  H: (count) => ({ hour: numeric(count), hourCycle: "h23" }),
  h: (count) => ({ hour: numeric(count), hourCycle: "h12" }),
  a: () => ({ hour12: true }),
  m: (count) => ({ minute: numeric(count) }),
  s: (count) => ({ second: numeric(count) }),
  z: (count) => ({ timeZoneName: count === 4 ? "long" : "short" }),
};

function dateOptions(styles: Record<string, string>, style: string): DateOptions {
  const medium = styles.medium ?? "";
  const skeleton = style.startsWith(SKELETON)
    ? style.slice(SKELETON.length).trim()
    : (styles[style] ?? medium);
  const options: DateOptions = {};
  for (const [run, letter = ""] of skeleton.matchAll(/([a-zA-Z])\1*/g)) {
    const known = DATE_LETTERS[letter];
    if (known === undefined) return dateOptions(styles, "medium");
    Object.assign(options, known(run.length));
  }
  return options;
}

export type Place = { language: string; timeZone?: string | undefined };

const made = new Map<string, unknown>();

function once<Made>(id: readonly (string | undefined)[], make: () => Made): Made | null {
  const key = id.join("\n");
  const known = made.get(key) as Made | null | undefined;
  if (known !== undefined) return known;
  let result: Made | null = null;
  try {
    result = make();
  } catch (error) {
    if (!(error instanceof RangeError || error instanceof TypeError)) throw error;
  }
  made.set(key, result);
  return result;
}

export function formatNumber(value: number | bigint, style: string, { language }: Place): string {
  const format = once(["number", style, language], () => {
    const { scale, ...options } = numberOptions(style);
    const formatter = new Intl.NumberFormat(language, options);
    return (given: number | bigint) =>
      formatter.format(scale === undefined ? given : Number(given) * scale);
  });
  return format?.(value) ?? String(value);
}

export function formatDate(
  value: Date,
  kind: "date" | "time",
  style: string,
  { language, timeZone }: Place,
): string {
  const formatter = once(
    [kind, style, language, timeZone],
    () =>
      new Intl.DateTimeFormat(language, {
        ...dateOptions(kind === "date" ? DATES : TIMES, style),
        ...(timeZone === undefined ? {} : { timeZone }),
      }),
  );
  return formatter?.format(value) ?? value.toISOString();
}

export function pluralForm(
  value: number,
  type: Intl.PluralRulesOptions["type"],
  { language }: Place,
): string {
  const rules = once(["plural", type, language], () => new Intl.PluralRules(language, { type }));
  return rules?.select(value) ?? "other";
}
