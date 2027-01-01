import { type Feature, readFeatures } from "../features";

export type Settings = {
  authSecret: string | undefined;
  appUrl: string | undefined;
  signupMode: "invite" | "open";
  signupAllowlist: readonly string[];
  mailFrom: string | undefined;
  ai: AiSettings;
  features: readonly Feature[];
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

function readTileLimit(value: string | undefined): number | null {
  if (value === undefined) return null;
  if (!/^\d+$/.test(value)) {
    throw new Error(
      `AI_MONTHLY_CELL_LIMIT must be a whole number of tiles per workspace and month, got "${value}"`,
    );
  }
  return Number(value);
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
    signupAllowlist: (source.SIGNUP_ALLOWLIST ?? "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter((email) => email !== ""),
    mailFrom: present(source.MAIL_FROM),
    ai: {
      apiKey: present(source.ANTHROPIC_API_KEY),
      baseUrl: present(source.ANTHROPIC_BASE_URL)?.replace(/\/+$/, ""),
      model: present(source.AI_MODEL) ?? DEFAULT_AI_MODEL,
      monthlyTileLimit: readTileLimit(present(source.AI_MONTHLY_CELL_LIMIT)),
    },
    features: readFeatures(source.FEATURES),
  };
}
