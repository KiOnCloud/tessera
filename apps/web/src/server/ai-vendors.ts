export const AI_VENDORS = ["anthropic", "openai", "google"] as const;
export type AiVendor = (typeof AI_VENDORS)[number];

export type SecondReader = {
  vendor: AiVendor;
  model: string;
  apiKey: string;
  baseUrl: string | undefined;
};

const COMPANIES: Record<AiVendor, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  google: "Google",
};

const isVendor = (name: string): name is AiVendor => AI_VENDORS.some((known) => known === name);

export const companiesOf = (readers: readonly Pick<SecondReader, "vendor">[]): string[] => [
  ...new Set(readers.map(({ vendor }) => COMPANIES[vendor])),
];

const ENTRY = /^([a-z]+)\/([\w.:-]+)$/;

export function readSecondReaders(
  value: string | undefined,
  access: Record<
    AiVendor,
    { key: string; apiKey: string | undefined; baseUrl: string | undefined }
  >,
): SecondReader[] {
  const entries = (value ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "");
  if (entries.length === 0) {
    throw new Error(
      'FEATURES turns "ai-vendors" on, so AI_SECOND_MODELS must name a model as vendor/model',
    );
  }
  return entries.map((entry) => {
    const [, vendor = "", model = ""] = ENTRY.exec(entry) ?? [];
    if (!isVendor(vendor)) {
      throw new Error(
        `AI_SECOND_MODELS lists models as vendor/model, where vendor is ${AI_VENDORS.join(", ")}, got "${entry}"`,
      );
    }
    const { key, apiKey, baseUrl } = access[vendor];
    if (apiKey === undefined) throw new Error(`AI_SECOND_MODELS names "${entry}", so set ${key}`);
    return { vendor, model, apiKey, baseUrl };
  });
}
