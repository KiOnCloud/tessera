import type { AttemptLimit } from "./repo/attempts";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

export type Attempted = {
  path: string | undefined;
  email: string;
  network: string | null;
  userId: string | null;
};

const always = (key: string, most: number, windowMs: number): AttemptLimit => ({
  key,
  most,
  windowMs,
});

const perNetwork = (
  network: string | null,
  name: string,
  most: number,
  windowMs: number,
): AttemptLimit[] => (network === null ? [] : [always(`${name}|${network}`, most, windowMs)]);

export const CHECKS_PASSWORD = ["/sign-in/email", "/verify-password", "/change-password"];

export function limitsOn({ path, email, network, userId }: Attempted): AttemptLimit[] {
  switch (path) {
    case "/sign-in/email":
      return [
        ...perNetwork(network, `password|${email}`, 10, 15 * MINUTE_MS),
        ...perNetwork(network, "password", 100, 15 * MINUTE_MS),
        always(`password|${email}`, 100, HOUR_MS),
      ];
    case "/verify-password":
    case "/change-password":
      return [always(`own-password|${userId}`, 10, 15 * MINUTE_MS)];
    case "/request-password-reset":
      return [...perNetwork(network, "reset", 20, HOUR_MS), always(`reset|${email}`, 5, HOUR_MS)];
    case "/sign-up/email":
      return perNetwork(network, "sign-up", 30, HOUR_MS);
    case "/sign-in/code":
      return perNetwork(network, "code", 60, 15 * MINUTE_MS);
    default:
      return [];
  }
}
