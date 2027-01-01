export const CHECK_IDS = [
  "placeholders",
  "icu",
  "length",
  "edge-spaces",
  "glossary",
  "broken-tags",
  "tags",
  "plural-forms",
  "missing-plural-forms",
  "empty-branch",
  "branch-placeholders",
  "placeholder-order",
  "numbers",
  "punctuation",
  "brackets",
  "symbols",
  "links",
  "spacing",
  "line-breaks",
  "capitalization",
  "all-caps",
  "repeated-word",
  "untranslated",
  "much-longer",
  "spelling",
  "grammar",
] as const;
export type CheckId = (typeof CHECK_IDS)[number];

export type CheckLevel = "error" | "warn";
export type CheckSetting = CheckLevel | "off";
export type CheckSettings = Partial<Record<CheckId, CheckSetting>>;
export const CHECK_SETTINGS = ["error", "warn", "off"] as const satisfies readonly CheckSetting[];
export type IgnoredFinding = { check: CheckId; detail: string };

export const LOCKED_CHECKS = ["placeholders", "icu"] as const satisfies readonly CheckId[];
export type LockedCheckId = (typeof LOCKED_CHECKS)[number];
export type ConfigurableCheckId = Exclude<CheckId, LockedCheckId>;

const lockedChecks: ReadonlySet<CheckId> = new Set(LOCKED_CHECKS);

export function isConfigurable(check: CheckId): check is ConfigurableCheckId {
  return !lockedChecks.has(check);
}

export const CONFIGURABLE_CHECKS: readonly ConfigurableCheckId[] = CHECK_IDS.filter(isConfigurable);

export const DEFAULT_LEVELS: Readonly<Record<CheckId, CheckLevel>> = {
  placeholders: "error",
  icu: "error",
  length: "warn",
  "edge-spaces": "warn",
  glossary: "warn",
  "broken-tags": "error",
  tags: "warn",
  "plural-forms": "error",
  "missing-plural-forms": "warn",
  "empty-branch": "warn",
  "branch-placeholders": "warn",
  "placeholder-order": "warn",
  numbers: "warn",
  punctuation: "warn",
  brackets: "warn",
  symbols: "warn",
  links: "warn",
  spacing: "warn",
  "line-breaks": "warn",
  capitalization: "warn",
  "all-caps": "warn",
  "repeated-word": "warn",
  untranslated: "warn",
  "much-longer": "warn",
  spelling: "warn",
  grammar: "warn",
};

export const levelsFor = (
  forProject: CheckSettings,
  forLanguage: CheckSettings | undefined,
): CheckSettings => ({ ...forProject, ...forLanguage });

export function keepCheckSettings(value: unknown): CheckSettings {
  const given = typeof value === "object" && value !== null ? value : {};
  return Object.fromEntries(
    Object.entries(given).filter(
      ([check, setting]) =>
        CONFIGURABLE_CHECKS.some((known) => known === check) &&
        CHECK_SETTINGS.some((known) => known === setting),
    ),
  );
}

export type CheckDescription = { label: string; description: string };

export const CHECK_DESCRIPTIONS: Readonly<Record<CheckId, CheckDescription>> = {
  placeholders: {
    label: "Placeholders",
    description: "The translation has the same placeholders as the source.",
  },
  icu: {
    label: "Plural and select",
    description: "The plural and select syntax can be read.",
  },
  length: {
    label: "Length",
    description: "The translation is within the character limit of the key.",
  },
  "edge-spaces": {
    label: "Edge spaces",
    description: "Leading and trailing spaces match the source.",
  },
  glossary: {
    label: "Glossary",
    description: "Glossary terms are kept or translated as the glossary says.",
  },
  "broken-tags": {
    label: "Broken tags",
    description: "Every tag such as <b> is opened, closed and nested correctly.",
  },
  tags: {
    label: "Tags",
    description: "The translation has the same tags as the source.",
  },
  "plural-forms": {
    label: "Impossible plural forms",
    description: "No plural branch has a name that the language never uses.",
  },
  "missing-plural-forms": {
    label: "Missing plural forms",
    description: "A plural has a branch for every form that the language needs.",
  },
  "empty-branch": {
    label: "Empty branches",
    description: "No plural or select branch is empty where the source has text.",
  },
  "branch-placeholders": {
    label: "Placeholders in branches",
    description: "Each plural or select branch has the placeholders it needs.",
  },
  "placeholder-order": {
    label: "Placeholder order",
    description:
      "Placeholders without a number, such as %s and %d, stay in the order of the source.",
  },
  numbers: {
    label: "Numbers",
    description: "Every number of the source is in the translation.",
  },
  punctuation: {
    label: "Punctuation",
    description:
      "The translation ends with the same mark as the source, as its language writes it.",
  },
  brackets: {
    label: "Brackets",
    description: "Brackets are closed and match the source.",
  },
  symbols: {
    label: "Symbols",
    description: "Percent, currency, arithmetic, arrow and emoji signs match the source.",
  },
  links: {
    label: "Links and emails",
    description: "Links and email addresses match the source.",
  },
  spacing: {
    label: "Spacing",
    description: "No doubled spaces, and non-breaking spaces where the source has them.",
  },
  "line-breaks": {
    label: "Line breaks",
    description: "The translation has as many line breaks as the source.",
  },
  capitalization: {
    label: "First letter",
    description: "The translation starts with a capital letter when the source does.",
  },
  "all-caps": {
    label: "All capitals",
    description: "The translation is in capital letters only when the source is.",
  },
  "repeated-word": {
    label: "Repeated words",
    description: "No word stands twice in a row by mistake.",
  },
  untranslated: {
    label: "Untranslated",
    description: "The translation is not the same as the source.",
  },
  "much-longer": {
    label: "Much longer",
    description: "The translation is not several times as long as the source.",
  },
  spelling: {
    label: "Spelling",
    description: "No word is spelled wrong, as far as AI found when it read the translation.",
  },
  grammar: {
    label: "Grammar",
    description:
      "The translation follows the grammar of its language, as far as AI found when it read it.",
  },
};
