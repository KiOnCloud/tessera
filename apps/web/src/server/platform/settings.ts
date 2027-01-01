import { type Feature, readFeatures } from "../features";

export type Settings = {
  authSecret: string | undefined;
  appUrl: string | undefined;
  signupMode: "invite" | "open";
  signupAllowlist: readonly string[];
  webhookPrivateHosts: readonly string[];
  mailFrom: string | undefined;
  ai: AiSettings;
  providers: ProviderSettings;
  clientAddressHeader: string | undefined;
  features: readonly Feature[];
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
};

export const DEFAULT_AI_MODEL = "claude-sonnet-5-6";

type Source = Readonly<Record<string, string | undefined>>;

const present = (value: string | undefined) => {
  const trimmed = value?.trim();
  return trimmed === "" ? undefined : trimmed;
};

const readList = (value = "") =>
  value
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry !== "");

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
  return { clients, standInUrl: present(source.PROVIDERS_URL)?.replace(/\/+$/, "") };
}

export function readSettings(source: Source): Settings {
  const signupMode = present(source.SIGNUP_MODE) ?? "invite";
  if (signupMode !== "invite" && signupMode !== "open") {
    throw new Error(`SIGNUP_MODE must be "invite" or "open", got "${signupMode}"`);
  }
  return {
    authSecret: present(source.BETTER_AUTH_SECRET),
    appUrl: present(source.APP_URL)?.replace(/\/+$/, ""),
    signupMode,
    signupAllowlist: readList(source.SIGNUP_ALLOWLIST),
    webhookPrivateHosts: readList(source.WEBHOOK_PRIVATE_HOSTS),
    mailFrom: present(source.MAIL_FROM),
    ai: {
      apiKey: present(source.ANTHROPIC_API_KEY),
      baseUrl: present(source.ANTHROPIC_BASE_URL)?.replace(/\/+$/, ""),
      model: present(source.AI_MODEL) ?? DEFAULT_AI_MODEL,
      monthlyTileLimit: readTileLimit(present(source.AI_MONTHLY_CELL_LIMIT)),
    },
    providers: readProviders(source),
    clientAddressHeader: present(source.CLIENT_ADDRESS_HEADER)?.toLowerCase(),
    features: readFeatures(source.FEATURES),
  };
}
