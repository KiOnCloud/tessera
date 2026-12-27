export type Settings = {
  authSecret: string | undefined;
  appUrl: string | undefined;
  signupMode: "invite" | "open";
  signupAllowlist: readonly string[];
  mailFrom: string | undefined;
};

type Source = Readonly<Record<string, string | undefined>>;

const present = (value: string | undefined) => {
  const trimmed = value?.trim();
  return trimmed === "" ? undefined : trimmed;
};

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
  };
}
