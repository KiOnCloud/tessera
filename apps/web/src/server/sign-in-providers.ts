import { genericOAuth } from "better-auth/plugins";
import { PROVIDER_IDS, type ProviderId, type ProviderSettings } from "./platform/settings";

const TIMEOUT_MS = 10_000;

type Places = { authorize: string; token: string; user: string; emails: string };

const PLACES: Record<ProviderId, Places> = {
  google: {
    authorize: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token",
    user: "https://openidconnect.googleapis.com/v1/userinfo",
    emails: "https://openidconnect.googleapis.com/v1/userinfo",
  },
  github: {
    authorize: "https://github.com/login/oauth/authorize",
    token: "https://github.com/login/oauth/access_token",
    user: "https://api.github.com/user",
    emails: "https://api.github.com/user/emails?per_page=100",
  },
};

const SCOPES: Record<ProviderId, string[]> = {
  google: ["openid", "email", "profile"],
  github: ["user:email"],
};

type Someone = { id: string; email: string; emailVerified: boolean; name: string };

async function ask(url: string, accessToken: string): Promise<unknown> {
  const response = await fetch(url, {
    headers: {
      authorization: `Bearer ${accessToken}`,
      accept: "application/json",
      "user-agent": "tessera",
    },
    redirect: "manual",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`the provider answered ${response.status}`);
  return response.json();
}

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? { ...value } : {};

const asText = (value: unknown) => (typeof value === "string" ? value.trim() : "");

const nameFor = (given: string, email: string) =>
  (given === "" ? (email.split("@")[0] ?? "") : given).slice(0, 80);

async function googlePerson(places: Places, accessToken: string): Promise<Someone | null> {
  const user = asRecord(await ask(places.user, accessToken));
  const id = asText(user.sub);
  const email = asText(user.email).toLowerCase();
  if (id === "" || email === "") return null;
  const emailVerified = user.email_verified === true;
  return { id, email, emailVerified, name: nameFor(asText(user.name), email) };
}

async function githubPerson(places: Places, accessToken: string): Promise<Someone | null> {
  const [user, listed] = await Promise.all([
    ask(places.user, accessToken).then(asRecord),
    ask(places.emails, accessToken),
  ]);
  const emails = Array.isArray(listed) ? listed.map(asRecord) : [];
  const primary = emails.find((entry) => entry.primary === true);
  const email = asText(primary?.email).toLowerCase();
  if (typeof user.id !== "number" || email === "") return null;
  return {
    id: String(user.id),
    email,
    emailVerified: primary?.verified === true,
    name: nameFor(asText(user.name) || asText(user.login), email),
  };
}

const PEOPLE = { google: googlePerson, github: githubPerson };

function placesOf(id: ProviderId, standInUrl: string | undefined): Places {
  if (standInUrl === undefined) return PLACES[id];
  const at = `${standInUrl}/${id}`;
  return {
    authorize: `${at}/authorize`,
    token: `${at}/token`,
    user: `${at}/user`,
    emails: `${at}/emails`,
  };
}

export const providersOn = ({ clients }: ProviderSettings): ProviderId[] =>
  PROVIDER_IDS.filter((id) => clients[id] !== undefined);

export function providersPlugin({ clients, standInUrl }: ProviderSettings) {
  return genericOAuth({
    config: PROVIDER_IDS.flatMap((id) => {
      const client = clients[id];
      if (client === undefined) return [];
      const places = placesOf(id, standInUrl);
      return [
        {
          providerId: id,
          ...client,
          authorizationUrl: places.authorize,
          tokenUrl: places.token,
          scopes: SCOPES[id],
          pkce: true,
          prompt: "select_account" as const,
          getUserInfo: async ({ accessToken }: { accessToken?: string }) =>
            accessToken === undefined ? null : PEOPLE[id](places, accessToken),
        },
      ];
    }),
  });
}
