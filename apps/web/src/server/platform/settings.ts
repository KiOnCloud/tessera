import { readSecondReaders, type SecondReader } from "../ai-vendors";
import { type Plans, readPlans } from "../billing/plans";
import { type Feature, readFeatures } from "../features";
import type { SiteLink } from "../site/document";

export type Settings = {
  authSecret: string | undefined;
  appUrl: string | undefined;
  signupMode: "invite" | "open";
  signupAllowlist: readonly string[];
  webhookPrivateHosts: readonly string[];
  mailFrom: string | undefined;
  guideMailFrom: string | undefined;
  siteLinks: readonly SiteLink[];
  statusUrl: string | undefined;
  summaryTo: string | undefined;
  ai: AiSettings;
  providers: ProviderSettings;
  clientAddressHeader: string | undefined;
  features: readonly Feature[];
  billing: BillingSettings | null;
};

export type BillingSettings = {
  plans: Plans;
  polar: { url: string; accessToken: string; webhookSecret: string };
};

export const PROVIDER_IDS = ["google", "github"] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];
export type ProviderClient = { clientId: string; clientSecret: string };
export type ProviderSettings = {
  clients: Partial<Record<ProviderId, ProviderClient>>;
  standInUrl: string | undefined;
};

export type AiSettings = {
  apiKey: string | undefined;
  baseUrl: string | undefined;
  model: string;
  monthlyTileLimit: number | null;
  secondReaders: readonly SecondReader[];
};

const POLAR_URL = "https://api.polar.sh";
export const DEFAULT_AI_MODEL = "claude-sonnet-5-6";

type Source = Readonly<Record<string, string | undefined>>;

const present = (value: string | undefined) => {
  const trimmed = value?.trim();
  return trimmed === "" ? undefined : trimmed;
};

const addressOf = (value: string | undefined) => present(value)?.replace(/\/+$/, "");

const readEntries = (value = "") =>
  value
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "");
const readList = (value?: string) => readEntries(value).map((entry) => entry.toLowerCase());

function readTileLimit(value: string | undefined): number | null {
  if (value === undefined) return null;
  if (!/^\d+$/.test(value)) {
    throw new Error(
      `AI_MONTHLY_CELL_LIMIT must be a whole number of tiles per workspace and month, got "${value}"`,
    );
  }
  return Number(value);
}

function readProviders(source: Source): ProviderSettings {
  const clients: ProviderSettings["clients"] = {};
  for (const id of PROVIDER_IDS) {
    const name = id.toUpperCase();
    const clientId = present(source[`${name}_CLIENT_ID`]);
    const clientSecret = present(source[`${name}_CLIENT_SECRET`]);
    if ((clientId === undefined) !== (clientSecret === undefined)) {
      throw new Error(`set both ${name}_CLIENT_ID and ${name}_CLIENT_SECRET, or neither`);
    }
    if (clientId !== undefined && clientSecret !== undefined) {
      clients[id] = { clientId, clientSecret };
    }
  }
  return { clients, standInUrl: addressOf(source.PROVIDERS_URL) };
}

function readAi(source: Source, features: readonly Feature[]): AiSettings {
  const apiKey = present(source.ANTHROPIC_API_KEY);
  const baseUrl = addressOf(source.ANTHROPIC_BASE_URL);
  return {
    apiKey,
    baseUrl,
    model: present(source.AI_MODEL) ?? DEFAULT_AI_MODEL,
    monthlyTileLimit: readTileLimit(present(source.AI_MONTHLY_CELL_LIMIT)),
    secondReaders: features.includes("ai-vendors")
      ? readSecondReaders(source.AI_SECOND_MODELS, {
          anthropic: { key: "ANTHROPIC_API_KEY", apiKey, baseUrl },
          openai: {
            key: "OPENAI_API_KEY",
            apiKey: present(source.OPENAI_API_KEY),
            baseUrl: addressOf(source.OPENAI_BASE_URL),
          },
          google: {
            key: "GEMINI_API_KEY",
            apiKey: present(source.GEMINI_API_KEY),
            baseUrl: addressOf(source.GEMINI_BASE_URL),
          },
        })
      : [],
  };
}

function readSiteLinks(value: string | undefined): SiteLink[] {
  return readEntries(value).map((entry) => {
    const at = entry.indexOf("=");
    const label = entry.slice(0, Math.max(at, 0)).trim();
    const url = entry.slice(at + 1).trim();
    if (label === "" || !/^(https:\/\/|mailto:)\S+$/.test(url)) {
      throw new Error(`SITE_LINKS must list label=https://address, got "${entry}"`);
    }
    return { label, url };
  });
}

function readStatusUrl(value: string | undefined): string | undefined {
  const url = addressOf(value);
  if (url !== undefined && !/^https?:\/\/\S+$/.test(url)) {
    throw new Error(`STATUS_URL must be a web address, got "${url}"`);
  }
  return url;
}

function readBilling(
  source: Source,
  features: readonly Feature[],
  appUrl: string | undefined,
): BillingSettings | null {
  if (!features.includes("billing")) return null;
  const accessToken = present(source.POLAR_ACCESS_TOKEN);
  const webhookSecret = present(source.POLAR_WEBHOOK_SECRET);
  if (accessToken === undefined || webhookSecret === undefined || appUrl === undefined) {
    throw new Error(
      "the feature billing needs APP_URL, POLAR_ACCESS_TOKEN and POLAR_WEBHOOK_SECRET",
    );
  }
  return {
    plans: readPlans(present(source.BILLING_PLANS), present(source.BILLING_CREDIT_PACKS)),
    polar: { url: addressOf(source.POLAR_API_URL) ?? POLAR_URL, accessToken, webhookSecret },
  };
}

export function readSettings(source: Source): Settings {
  const features = readFeatures(source.FEATURES);
  const signupMode = present(source.SIGNUP_MODE) ?? "invite";
  if (signupMode !== "invite" && signupMode !== "open") {
    throw new Error(`SIGNUP_MODE must be "invite" or "open", got "${signupMode}"`);
  }
  const appUrl = addressOf(source.APP_URL);
  const mailFrom = present(source.MAIL_FROM);
  if (features.includes("guide-emails") && (appUrl === undefined || mailFrom === undefined)) {
    throw new Error("the feature guide-emails needs APP_URL and MAIL_FROM");
  }
  return {
    authSecret: present(source.BETTER_AUTH_SECRET),
    appUrl,
    signupMode,
    signupAllowlist: readList(source.SIGNUP_ALLOWLIST),
    webhookPrivateHosts: readList(source.WEBHOOK_PRIVATE_HOSTS),
    mailFrom,
    guideMailFrom: present(source.GUIDE_MAIL_FROM),
    siteLinks: readSiteLinks(source.SITE_LINKS),
    statusUrl: readStatusUrl(source.STATUS_URL),
    summaryTo: present(source.SUMMARY_TO),
    ai: readAi(source, features),
    providers: readProviders(source),
    clientAddressHeader: present(source.CLIENT_ADDRESS_HEADER)?.toLowerCase(),
    features,
    billing: readBilling(source, features, appUrl),
  };
}
