import type { Client } from "../client";
import { type Context, Failure } from "../context";
import { findLogin, forgetLogin, loginsFile, saveLogin } from "../logins";

export async function login(
  context: Context,
  url: string,
  clientWith: (token: string | null) => Client,
): Promise<number> {
  const visitor = clientWith(null);
  const asked = await visitor.startLogin(`tessera on ${context.machine}`);
  context.out(`Open this page and approve the login:\n\n  ${asked.page}\n`);
  context.out(`The page must show the code ${asked.code}. Waiting for you…`);
  const rounds = Math.ceil(asked.expiresInSeconds / asked.askAgainSeconds);
  for (let round = 0; round < rounds; round++) {
    await context.sleep(asked.askAgainSeconds * 1000);
    const state = await visitor.collectLogin(asked.device);
    if (state.status === "approved") {
      const before = await findLogin(context, url);
      await saveLogin(context, url, state.token);
      if (before !== undefined) await clientWith(before).endLogin();
      context.out(`Logged in to ${url}. The login is kept in ${loginsFile(context)}.`);
      return 0;
    }
    if (state.status === "denied") throw new Failure("The login was denied.");
    if (state.status === "expired") break;
  }
  throw new Failure("The login was not approved in time. Run tessera login again.");
}

export async function logout(
  context: Context,
  url: string,
  clientWith: (token: string | null) => Client,
): Promise<number> {
  const token = await findLogin(context, url);
  if (token === undefined) {
    context.out(`You are not logged in to ${url}.`);
    return 0;
  }
  await clientWith(token).endLogin();
  await forgetLogin(context, url);
  context.out(`Logged out of ${url}.`);
  return 0;
}
