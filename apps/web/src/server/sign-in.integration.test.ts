import { expect, test } from "vitest";
import { STAND_IN_CLIENT } from "../../test/stand-in-providers";
import { createTeamHarness } from "../../test/team-harness";
import { answerSignInReturn } from "./auth-endpoints";
import { authorize } from "./authz";
import { account, attempt, loginCode, session, user } from "./db/schema";
import { resolveIdentity } from "./identity";
import type { Settings } from "./platform/settings";
import { forgetAttempts } from "./repo/attempts";
import { deleteAccount } from "./repo/deletion";
import { forgetLoginCodes } from "./repo/login-codes";
import { findPersonByEmail, listWaysIn, saveLocaleOf } from "./repo/people";
import { acceptInvite, createWorkspace, inviteMember } from "./team";

const withProviders: Partial<Settings> = {
  providers: {
    clients: { google: STAND_IN_CLIENT, github: STAND_IN_CLIENT },
    standInUrl: "http://providers.test",
  },
};
const minute = 60_000;

const person = (email: string, verified = true) => ({ id: 7, email, verified, name: "Mai Tran" });

async function startWithOwner(settings: Partial<Settings> = {}) {
  const harness = await createTeamHarness({ ...withProviders, ...settings });
  const headers = await harness.signUp("owner@acme.test");
  await createWorkspace(harness.deps, headers, "Acme");
  const actor = authorize("member.invite", await resolveIdentity(harness, headers));
  const invite = async (email: string) => {
    const { link } = await inviteMember(harness.deps, headers, actor, {
      email,
      role: "translator",
      languages: ["vi"],
      projects: null,
      workspaceName: "Acme",
    });
    await harness.settled();
    harness.sent.length = 0;
    return harness.tokenOf(link);
  };
  const who = async (sessionHeaders: Headers) =>
    (await resolveIdentity(harness, sessionHeaders))?.user.email ?? null;
  const emails = async () =>
    (await harness.db.select({ email: user.email }).from(user)).map(({ email }) => email).sort();
  return { harness, headers, invite, who, emails };
}

test("with sign-up by invitation no code and no provider makes an account for a stranger", async () => {
  const { harness, emails } = await startWithOwner();

  const asked = await harness.askCode("stranger@else.test");
  expect(asked.mail).toBeUndefined();
  await expect(harness.enterCode(asked.request, "123456")).rejects.toThrow("That is not the code");
  for (const provider of ["google", "github"] as const) {
    const visit = await harness.visitProvider(provider, person("stranger@else.test"));
    expect(visit.location).toMatch(/^(http:\/\/tessera\.test)?\/failed\?error=.*invitation/i);
  }
  expect(await emails()).toEqual(["owner@acme.test"]);
});

test("a proven address with an open invitation signs up with a code or a provider and joins", async () => {
  const { harness, invite, who } = await startWithOwner();
  const byCode = await invite("mai@acme.test");
  const byGoogle = await invite("bao@acme.test");

  const asked = await harness.askCode("Mai@acme.test", { name: "Mai" });
  expect(asked.mail).toMatchObject({ to: "mai@acme.test" });
  const coded = await harness.enterCode(asked.request, asked.code);
  expect(coded.answer).toEqual({ state: "signed-in" });
  const visit = await harness.visitProvider("google", person("bao@acme.test"));
  expect(visit.location).toMatch(/\/next$/);

  for (const [token, headers, email] of [
    [byCode, coded.headers, "mai@acme.test"],
    [byGoogle, visit.headers, "bao@acme.test"],
  ] as const) {
    expect(await who(headers)).toBe(email);
    const identity = await resolveIdentity(harness, headers);
    if (identity === null) throw new Error("nobody is signed in");
    await acceptInvite(harness.deps, headers, identity.user, token, new Date());
    expect((await resolveIdentity(harness, headers))?.membership).toMatchObject({
      role: "translator",
      languages: ["vi"],
    });
  }
  expect(await findPersonByEmail(harness.db, "mai@acme.test")).toMatchObject({
    name: "Mai",
    emailVerified: true,
  });
});

test("a password does not prove the address, so it still needs the invite link itself", async () => {
  const { harness, invite } = await startWithOwner();
  await invite("mai@acme.test");
  await expect(harness.signUp("mai@acme.test")).rejects.toThrow("invitation only");
});

test("a provider that has not verified the address opens nothing, even where anyone may sign up", async () => {
  const { harness, emails } = await startWithOwner({ signupMode: "open" });
  for (const provider of ["google", "github"] as const) {
    const visit = await harness.visitProvider(provider, person("mai@acme.test", false));
    expect(visit.location).toMatch(/\/failed\?error=.*verified/i);
    const owner = await harness.visitProvider(provider, person("owner@acme.test", false));
    expect(owner.location).toContain("/failed?error=");
  }
  expect(await emails()).toEqual(["owner@acme.test"]);
});

test("a provider leaves for its own page with a fresh state and a code challenge", async () => {
  const { harness } = await startWithOwner({ signupMode: "open" });
  const first = await harness.visitProvider("github", person("mai@acme.test"));
  const second = await harness.visitProvider("github", person("mai@acme.test"));
  const query = first.leaving.searchParams;
  expect(first.leaving.origin + first.leaving.pathname).toBe(
    "http://providers.test/github/authorize",
  );
  expect(query.get("redirect_uri")).toBe("http://tessera.test/api/auth/callback/github");
  expect(query.get("code_challenge_method")).toBe("S256");
  expect(query.get("prompt")).toBe("select_account");
  expect(query.get("state")).not.toBe(second.leaving.searchParams.get("state"));
});

test("only the return from a provider is answered, so no rule can be walked around", async () => {
  const { harness, headers } = await startWithOwner();
  const ask = async (path: string, body: Record<string, unknown> = {}) => {
    const sent = new Headers(headers);
    sent.set("content-type", "application/json");
    sent.set("origin", "http://tessera.test");
    const request = new Request(`http://tessera.test/api/auth/${path}`, {
      method: "POST",
      headers: sent,
      body: JSON.stringify(body),
    });
    return (await answerSignInReturn(harness.auth, request)).status;
  };
  const invited = { email: "nam@acme.test", role: "translator" };
  expect(await ask("organization/invite-member", invited)).toBe(404);
  expect(await ask("organization/delete")).toBe(404);
  expect(await ask("sign-in/email", { email: "owner@acme.test", password: "x" })).toBe(404);
  const back = new Request("http://tessera.test/api/auth/callback/github?code=a&state=b");
  expect((await answerSignInReturn(harness.auth, back)).status).toBe(302);
});

test("the tokens of a provider are not stored", async () => {
  const { harness } = await startWithOwner({ signupMode: "open" });
  await harness.visitProvider("github", person("mai@acme.test"));
  const stored = (await harness.db.select().from(account)).find(
    ({ providerId }) => providerId === "github",
  );
  expect(stored).toMatchObject({ accountId: "7", accessToken: null, refreshToken: null });
  expect(JSON.stringify(stored)).not.toContain("stand-in-token");
});

test("a provider joins an existing account only after its address was proven", async () => {
  const { harness, who } = await startWithOwner();
  const early = await harness.visitProvider("google", person("owner@acme.test"));
  expect(early.location).toMatch(/\/failed\?error=.*not_linked/);

  const asked = await harness.askCode("owner@acme.test");
  await harness.enterCode(asked.request, asked.code, "keep");
  const proven = await harness.visitProvider("google", person("owner@acme.test"));
  expect(proven.location).toMatch(/\/next$/);
  expect(await who(proven.headers)).toBe("owner@acme.test");
});

test("a signed-in person connects a provider that knows them by another address", async () => {
  const { harness, headers, who, emails } = await startWithOwner();
  const linked = await harness.visitProvider("github", person("olivia@home.test"), {
    headers,
    link: true,
  });
  expect(linked.location).toMatch(/\/next$/);
  const back = await harness.visitProvider("github", person("olivia@home.test"));
  expect(await who(back.headers)).toBe("owner@acme.test");
  expect(await emails()).toEqual(["owner@acme.test"]);
});

test("the first code into an unproven account asks about the other ways in, and can end them", async () => {
  const { harness, headers, who } = await startWithOwner();
  await harness.visitProvider("github", person("someone@else.test"), { headers, link: true });
  const asked = await harness.askCode("owner@acme.test");

  const question = await harness.enterCode(asked.request, asked.code);
  expect(question.answer).toEqual({
    state: "other-ways",
    waysIn: ["credential", "github"],
    createdAs: "owner",
  });
  expect(question.headers.get("cookie")).toBe("");

  const opened = await harness.enterCode(asked.request, asked.code, "end");
  expect(await who(opened.headers)).toBe("owner@acme.test");
  expect(await who(headers)).toBeNull();
  await expect(harness.signIn("owner@acme.test")).rejects.toThrow("Invalid email or password");
  const owner = await findPersonByEmail(harness.db, "owner@acme.test");
  expect(owner?.emailVerified).toBe(true);
  expect(await listWaysIn(harness.db, owner?.id ?? "")).toEqual([]);

  const later = await harness.askCode("owner@acme.test", { at: new Date(Date.now() + minute) });
  expect((await harness.enterCode(later.request, later.code)).answer).toEqual({
    state: "signed-in",
  });
});

test("a code works once, in one browser, for ten minutes and five tries", async () => {
  const { harness } = await startWithOwner();
  const old = await harness.askCode("owner@acme.test", { at: new Date(Date.now() - 11 * minute) });
  await expect(harness.enterCode(old.request, old.code)).rejects.toThrow("no longer works");

  const first = await harness.askCode("owner@acme.test");
  await expect(harness.enterCode("another browser", first.code)).rejects.toThrow("no longer works");
  await expect(harness.enterCode(first.request, "12345")).rejects.toThrow("6 digits");
  const spaced = `${first.code?.slice(0, 3)} ${first.code?.slice(3)}`;
  await harness.enterCode(first.request, spaced, "keep");
  await expect(harness.enterCode(first.request, first.code)).rejects.toThrow("no longer works");

  const second = await harness.askCode("owner@acme.test", { at: new Date(Date.now() + minute) });
  const wrong = second.code === "000000" ? "000001" : "000000";
  for (let tries = 1; tries <= 4; tries++) {
    await expect(harness.enterCode(second.request, wrong)).rejects.toThrow("That is not the code");
  }
  await expect(harness.enterCode(second.request, wrong)).rejects.toThrow("no longer works");
  await expect(harness.enterCode(second.request, second.code)).rejects.toThrow("no longer works");
});

test("two requests with one code open one session", async () => {
  const { harness } = await startWithOwner({ signupMode: "open" });
  const asked = await harness.askCode("mai@acme.test");
  const results = await Promise.allSettled([
    harness.enterCode(asked.request, asked.code),
    harness.enterCode(asked.request, asked.code),
  ]);
  expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
});

test("codes are limited alike for known and unknown addresses", async () => {
  const { harness } = await startWithOwner();
  const start = Date.now();
  for (const email of ["owner@acme.test", "stranger@else.test"]) {
    const ask = (at: number, network: string | null = "203.0.113.7") =>
      harness.askCode(email, { at: new Date(at), network });
    await ask(start);
    await expect(ask(start + 1000)).rejects.toThrow("Wait 30 seconds");
    for (let n = 1; n < 10; n++) await ask(start + n * minute);
    await expect(ask(start + 10 * minute)).rejects.toThrow("Too many codes");
    for (let n = 0; n < 20; n++) await ask(start + 11 * minute, `198.51.100.${n}`);
    await expect(ask(start + 11 * minute, "192.0.2.1")).rejects.toThrow("Too many codes");
  }
  await expect(
    harness.askCode("third@else.test", {
      at: new Date(start + 12 * minute),
      network: "203.0.113.7",
    }),
  ).rejects.toThrow("Too many codes");

  await forgetLoginCodes(harness.db, new Date(start + 48 * 60 * minute));
  expect(await harness.db.select().from(loginCode)).toEqual([]);
});

test("a server without email offers no codes, and a code whose email failed never works", async () => {
  const silent = await createTeamHarness({}, false);
  await expect(silent.askCode("owner@acme.test")).rejects.toThrow("does not send email");

  const { harness } = await startWithOwner();
  const { mailer } = harness.deps;
  if (mailer === null) throw new Error("the harness has no mailer");
  let code = "";
  mailer.send = async (mail) => {
    code = /\d{6}/.exec(mail.text)?.[0] ?? "";
    throw new Error("no connection");
  };
  const asking = harness.askCode("owner@acme.test");
  await expect(asking).rejects.toThrow("no connection");
  const [stored] = await harness.db.select().from(loginCode);
  expect(stored?.sentAt).toBeNull();
  expect(code).toMatch(/^\d{6}$/);
});

test("password guesses stop after ten from one network, and a right one is not counted", async () => {
  const { harness } = await startWithOwner({ clientAddressHeader: "x-client" });
  const signIn = (password: string, network: string) =>
    harness.auth.api.signInEmail({
      body: { email: "owner@acme.test", password },
      headers: new Headers({ "x-client": network }),
    });
  for (let n = 0; n < 12; n++) await signIn(harness.password, "203.0.113.7");
  for (let n = 0; n < 10; n++) {
    await expect(signIn("wrong guess", "203.0.113.7")).rejects.toThrow("Invalid email");
  }
  await expect(signIn(harness.password, "203.0.113.7")).rejects.toThrow("Too many attempts");
  await expect(signIn(harness.password, "198.51.100.1")).resolves.toBeDefined();

  await forgetAttempts(harness.db, new Date(Date.now() + 2 * 60 * minute));
  expect(await harness.db.select().from(attempt)).toEqual([]);
  await expect(signIn(harness.password, "203.0.113.7")).resolves.toBeDefined();
});

test("a signed-in browser cannot guess the password of its account either", async () => {
  const { harness, headers } = await startWithOwner();
  const check = (password: string) =>
    harness.auth.api.verifyPassword({ body: { password }, headers });
  for (let n = 0; n < 10; n++) await expect(check("wrong guess")).rejects.toThrow();
  await expect(check(harness.password)).rejects.toThrow("Too many attempts");
});

test("a reset link proves the address and drops accounts that were connected before", async () => {
  const { harness, headers, who } = await startWithOwner();
  await harness.visitProvider("github", person("someone@else.test"), { headers, link: true });
  await harness.auth.api.requestPasswordReset({ body: { email: "owner@acme.test" } });
  await harness.settled();
  const link = harness.sent.at(-1)?.text.match(/reset-password\/(\S+)/)?.[1] ?? "";
  await harness.auth.api.resetPassword({
    body: { token: link, newPassword: "a new long password" },
  });

  const owner = await findPersonByEmail(harness.db, "owner@acme.test");
  expect(owner?.emailVerified).toBe(true);
  expect(await listWaysIn(harness.db, owner?.id ?? "")).toMatchObject([
    { providerId: "credential" },
  ]);
  expect(await who(headers)).toBeNull();
  await expect(harness.signIn("owner@acme.test", "a new long password")).resolves.toBeDefined();
});

test("emails and a new browser use the language a person chose", async () => {
  const { harness } = await startWithOwner();
  const owner = await findPersonByEmail(harness.db, "owner@acme.test");
  await saveLocaleOf(harness.db, owner?.id ?? "", "vi");

  await harness.auth.api.requestPasswordReset({ body: { email: "owner@acme.test" } });
  await harness.settled();
  expect(harness.sent.at(-1)?.subject).toBe("Đặt lại mật khẩu Tessera");

  const elsewhere = await harness.auth.api.signInEmail({
    body: { email: "owner@acme.test", password: harness.password },
    headers: new Headers({ "accept-language": "en" }),
    returnHeaders: true,
  });
  expect(elsewhere.headers.getSetCookie().join("\n")).toContain("tessera_locale=vi");

  await harness.auth.api.signInEmail({
    body: { email: "owner@acme.test", password: harness.password },
    headers: new Headers({ cookie: "tessera_locale=en" }),
  });
  expect((await findPersonByEmail(harness.db, "owner@acme.test"))?.locale).toBe("en");
});

test("deleting an account ends its codes and sessions", async () => {
  const { harness, invite } = await startWithOwner();
  await invite("mai@acme.test");
  const asked = await harness.askCode("mai@acme.test");
  await harness.enterCode(asked.request, asked.code);
  const open = await harness.askCode("mai@acme.test", { at: new Date(Date.now() + minute) });
  const mai = await findPersonByEmail(harness.db, "mai@acme.test");
  await deleteAccount(harness.db, mai?.id ?? "", new Date());

  await expect(harness.enterCode(open.request, open.code)).rejects.toThrow("no longer works");
  const left = (await harness.db.select().from(session)).filter(({ userId }) => userId === mai?.id);
  expect(left).toEqual([]);
});
