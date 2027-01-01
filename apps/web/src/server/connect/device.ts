import type { ApiLogin, ApiLoginState } from "@tessera/core/api";
import { untranslated } from "~/i18n/text";
import { KEY_SCOPES } from "../authz";
import { fields, text } from "../input";
import { Refusal } from "../refusal";
import { countAttempts } from "../repo/attempts";
import { collectDeviceLogin, DEVICE_LIFETIME_MS, saveDeviceLogin } from "../repo/connections";
import { shownName } from "./client-details";
import type { OAuthDeps } from "./oauth";

const LETTERS = "BCDFGHJKLMNPQRSTVWXZ";
const HALF = 4;
const HOUR_MS = 60 * 60_000;
const ASK_AGAIN_SECONDS = 3;
const TRIES = 5;

const newCode = () =>
  [...crypto.getRandomValues(new Uint32Array(HALF * 2))]
    .map((number) => LETTERS[number % LETTERS.length])
    .join("");

export const shownCode = (code: string) => `${code.slice(0, HALF)}-${code.slice(HALF)}`;

export const readCode = (given: string): string =>
  given
    .toUpperCase()
    .replace(/[^A-Z]/g, "")
    .slice(0, HALF * 2);

type DeviceDeps = Pick<OAuthDeps, "db" | "origin" | "network" | "now">;

export async function startLogin(
  { db, origin, network, now }: DeviceDeps,
  body: unknown,
): Promise<ApiLogin> {
  const limits = [
    ...(network === null ? [] : [{ key: `device|${network}`, most: 30, windowMs: HOUR_MS }]),
    { key: "device|all", most: 600, windowMs: HOUR_MS },
  ];
  if (!(await countAttempts(db, limits, now))) {
    throw new Refusal(429, untranslated("Too many logins were started. Try again later."));
  }
  const name = shownName(fields(body).name, "tessera");
  for (let tries = 0; tries < TRIES; tries++) {
    const userCode = newCode();
    const saved = await saveDeviceLogin(db, { userCode, name, scopes: [...KEY_SCOPES] }, now);
    if (saved === null) continue;
    return {
      device: saved.deviceToken,
      code: shownCode(userCode),
      page: `${origin}/device?code=${shownCode(userCode)}`,
      expiresInSeconds: DEVICE_LIFETIME_MS / 1000,
      askAgainSeconds: ASK_AGAIN_SECONDS,
    };
  }
  throw new Error("no free code was found");
}

export const collectLogin = (
  { db, now }: Pick<OAuthDeps, "db" | "now">,
  body: unknown,
): Promise<ApiLoginState> =>
  collectDeviceLogin(db, text(fields(body).device, "field.code", 100), now);
