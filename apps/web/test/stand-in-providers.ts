export type ProviderPerson = {
  id: number;
  email: string;
  verified: boolean;
  name: string;
};

export const STAND_IN_CLIENT = { clientId: "stand-in-client", clientSecret: "stand-in-secret" };

type Answer = { status: number; body: unknown };

function personAt(provider: string, place: string, person: ProviderPerson): Answer {
  const { id, email, verified, name } = person;
  if (place === "user" && provider === "google") {
    return { status: 200, body: { sub: String(id), email, email_verified: verified, name } };
  }
  if (place === "user") return { status: 200, body: { id, login: name, name } };
  const other = { email: `old-${email}`, primary: false, verified: true };
  return { status: 200, body: [other, { email, primary: true, verified }] };
}

export function answerAsProvider(
  path: string,
  authorization: string | null,
  person: ProviderPerson | null,
): Answer {
  const [provider = "", place = ""] = path.split("/").filter((part) => part !== "");
  if (person === null) return { status: 500, body: { error: "server_error" } };
  if (place === "token") {
    return { status: 200, body: { access_token: "stand-in-token", token_type: "bearer" } };
  }
  if (authorization !== "Bearer stand-in-token") return { status: 401, body: {} };
  return personAt(provider, place, person);
}
