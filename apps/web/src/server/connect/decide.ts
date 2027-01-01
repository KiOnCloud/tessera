import type { KeyScope } from "../authz";
import type { Db } from "../platform";
import { Refusal } from "../refusal";
import { countAttempts } from "../repo/attempts";
import {
  approveRequest,
  decideDeviceLogin,
  dropRequest,
  findDeviceLogin,
  findRequest,
} from "../repo/connections";
import { findMembership } from "../repo/members";
import { readCode, shownCode } from "./device";
import { type Destination, destinationOf, withAnswer } from "./redirect-address";

const LOOKUPS = 30;
const LOOKUP_WINDOW_MS = 15 * 60_000;

export type Choice = { workspaceId: string; scopes: readonly KeyScope[] };
export type Asking = { name: string; scopes: KeyScope[] };
type Deps = { db: Db; origin: string; userId: string; now: Date };

async function requireMembership({ db, userId }: Deps, workspaceId: string): Promise<void> {
  if ((await findMembership(db, userId, workspaceId)) === null) {
    throw new Refusal(403, "refusal.notMember");
  }
}

export async function readAsking(
  { db, now }: Deps,
  request: string,
): Promise<Asking & { destination: Destination }> {
  const { clientName, scopes, redirectUri } = await findRequest(db, request, now);
  return { name: clientName, scopes, destination: destinationOf(redirectUri) };
}

export async function decideAsking(
  deps: Deps,
  request: string,
  choice: Choice | null,
): Promise<{ location: string }> {
  const { db, origin, userId, now } = deps;
  if (choice === null) {
    const { redirectUri, state } = await findRequest(db, request, now);
    await dropRequest(db, request);
    const answer = { error: "access_denied", state, iss: origin };
    return { location: withAnswer(redirectUri, answer) };
  }
  await requireMembership(deps, choice.workspaceId);
  const approved = await approveRequest(db, request, { userId, ...choice }, now);
  const { redirectUri, state } = approved.request;
  return { location: withAnswer(redirectUri, { code: approved.code, state, iss: origin }) };
}

async function countLookup({ db, userId, now }: Deps): Promise<void> {
  const limit = { key: `device-code|${userId}`, most: LOOKUPS, windowMs: LOOKUP_WINDOW_MS };
  if (!(await countAttempts(db, [limit], now))) {
    throw new Refusal(429, "refusal.tooManyDeviceCodes");
  }
}

export async function readLogin(deps: Deps, given: string): Promise<Asking & { code: string }> {
  await countLookup(deps);
  const code = readCode(given);
  const { name, scopes } = await findDeviceLogin(deps.db, code, deps.now);
  return { name, scopes, code: shownCode(code) };
}

export async function decideLogin(
  deps: Deps,
  given: string,
  choice: Choice | null,
): Promise<{ approved: boolean }> {
  await countLookup(deps);
  if (choice !== null) await requireMembership(deps, choice.workspaceId);
  const approver = choice === null ? null : { userId: deps.userId, ...choice };
  await decideDeviceLogin(deps.db, readCode(given), approver, deps.now);
  return { approved: choice !== null };
}
