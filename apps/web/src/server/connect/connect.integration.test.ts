import { expect, test } from "vitest";
import { addMember, addWorkspace, createProjectFixture, now } from "../../../test/project-fixture";
import { identifyCaller, takeSeat } from "../api-auth";
import { connectedClient, connection, member } from "../db/schema";
import { endConnection, forgetConnections, listConnections } from "../repo/connections";
import { hashToken, randomToken } from "../secret-token";
import { decideAsking, decideLogin, readAsking, readLogin } from "./decide";
import { collectLogin, startLogin } from "./device";
import {
  askToConnect,
  exchangeForTokens,
  type OAuthDeps,
  registerClient,
  revokeToken,
} from "./oauth";

const origin = "https://tessera.example";
const callback = "http://127.0.0.1/callback";
const minutes = (count: number, from = now) => new Date(from.getTime() + count * 60_000);
const bearer = (token: string) => new Headers({ authorization: `Bearer ${token}` });
type Tokens = { access_token: string; refresh_token: string; scope: string };
type Registered = { client_id: string; client_secret?: string };

async function visit() {
  const fixture = await createProjectFixture();
  const { db, project } = fixture;
  const userId = await addMember(db, project, "Dao", { role: "developer" });
  const depsAt = (at: Date): OAuthDeps => ({
    db,
    origin,
    readPage: async () => ({ status: 404, text: null }),
    network: "203.0.113.9",
    now: at,
  });
  const choice = { workspaceId: project.workspaceId, scopes: ["read", "translate"] as const };
  const deciding = (at: Date = now, who = userId) => ({ db, origin, userId: who, now: at });
  return { ...fixture, userId, depsAt, choice, deciding };
}

async function connected(details: object = { token_endpoint_auth_method: "none" }) {
  const visited = await visit();
  const { depsAt, deciding, choice } = visited;
  const app = (await registerClient(depsAt(now), {
    client_name: "Helper",
    redirect_uris: [callback],
    ...details,
  })) as Registered;
  const verifier = randomToken();
  const ask = async (changed: Record<string, string> = {}) =>
    askToConnect(
      depsAt(now),
      new URLSearchParams({
        client_id: app.client_id,
        redirect_uri: "http://127.0.0.1:5123/callback",
        response_type: "code",
        code_challenge: await hashToken(verifier),
        code_challenge_method: "S256",
        scope: "read translate",
        state: "s1",
        resource: `${origin}/mcp`,
        ...changed,
      }),
    );
  const askOnce = async (changed?: Record<string, string>) => {
    const asked = await ask(changed);
    if (!("request" in asked)) throw new Error(asked.problem);
    return asked.request;
  };
  const approve = async () => {
    const { location } = await decideAsking(deciding(), await askOnce(), choice);
    return new URL(location);
  };
  const exchange = (code: string, changed: Record<string, string> = {}, at = now) =>
    exchangeForTokens(
      depsAt(at),
      new Headers(),
      new URLSearchParams({
        grant_type: "authorization_code",
        client_id: app.client_id,
        code,
        code_verifier: verifier,
        ...changed,
      }),
    ) as Promise<Tokens>;
  const refresh = (token: string, at: Date) =>
    exchangeForTokens(
      depsAt(at),
      new Headers(),
      new URLSearchParams({
        grant_type: "refresh_token",
        client_id: app.client_id,
        refresh_token: token,
      }),
    ) as Promise<Tokens>;
  return { ...visited, app, ask, askOnce, approve, exchange, refresh };
}

const codeIn = (answer: URL) => answer.searchParams.get("code") ?? "";

test("an app asks, a person approves, and the app then works as that person within what was approved", async () => {
  const { db, project, userId, deciding, askOnce, choice, exchange } = await connected();
  const request = await askOnce({ scope: "read write translate" });
  expect(await readAsking(deciding(), request)).toEqual({
    name: "Helper",
    scopes: ["read", "write", "translate"],
    destination: { kind: "computer" },
  });

  const answer = new URL((await decideAsking(deciding(), request, choice)).location);

  expect(answer.origin).toBe("http://127.0.0.1:5123");
  expect(answer.searchParams.get("state")).toBe("s1");
  expect(answer.searchParams.get("iss")).toBe(origin);
  const tokens = await exchange(codeIn(answer));
  expect(tokens.scope).toBe("read translate");
  const caller = await identifyCaller(db, bearer(tokens.access_token), now, "agent");
  expect(caller).toMatchObject({ kind: "person", userId, scopes: ["read", "translate"] });
  expect((await takeSeat(db, caller, project.slug, "translation.save", now)).by.actorId).toBe(
    userId,
  );
  await expect(takeSeat(db, caller, project.slug, "key.create", now)).rejects.toMatchObject({
    status: 403,
  });
  expect(await listConnections(db, userId, now)).toMatchObject([
    { name: "Helper", workspace: "Acme", scopes: ["read", "translate"], command: false },
  ]);
});

test("the token of an app opens the MCP address only, and only for an hour", async () => {
  const { db, approve, exchange } = await connected();
  const { access_token } = await exchange(codeIn(await approve()));
  const headers = bearer(access_token);

  await expect(identifyCaller(db, headers, now, "api")).rejects.toMatchObject({ status: 401 });
  await expect(identifyCaller(db, headers, minutes(59), "agent")).resolves.toBeDefined();
  await expect(identifyCaller(db, headers, minutes(61), "agent")).rejects.toMatchObject({
    status: 401,
  });
});

test("a request is decided once", async () => {
  const { deciding, askOnce, choice } = await connected();
  const request = await askOnce();

  await decideAsking(deciding(), request, choice);

  await expect(decideAsking(deciding(), request, choice)).rejects.toMatchObject({ status: 410 });
  const late = await askOnce();
  await expect(readAsking(deciding(minutes(11)), late)).rejects.toMatchObject({ status: 410 });
});

test("a person who denies sends the app away with nothing", async () => {
  const { db, userId, deciding, askOnce } = await connected();
  const request = await askOnce();

  const { location } = await decideAsking(deciding(), request, null);

  expect(new URL(location).searchParams.get("error")).toBe("access_denied");
  expect(await listConnections(db, userId, now)).toEqual([]);
  await expect(readAsking(deciding(), request)).rejects.toMatchObject({ status: 410 });
});

test("nobody connects an app to a workspace they are not in, or gives it more than it asked", async () => {
  const { db, deciding, askOnce, choice } = await connected();
  const elsewhere = await addWorkspace(db, "Globex");
  const request = await askOnce({ scope: "read" });

  await expect(
    decideAsking(deciding(), request, { ...choice, workspaceId: elsewhere }),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    decideAsking(deciding(), request, { ...choice, scopes: ["write"] }),
  ).rejects.toMatchObject({ status: 400 });
});

test("a code works once, for its own app, address and proof, and not for long", async () => {
  const { db, userId, depsAt, approve, exchange } = await connected();
  const other = (await registerClient(depsAt(now), {
    redirect_uris: [callback],
    token_endpoint_auth_method: "none",
  })) as Registered;
  const code = codeIn(await approve());
  const refused = { error: "invalid_grant" };

  await expect(exchange(code, { code_verifier: randomToken() })).rejects.toMatchObject(refused);
  await expect(exchange(code, { code_verifier: "" })).rejects.toMatchObject(refused);
  await expect(exchange(code, { client_id: other.client_id })).rejects.toMatchObject(refused);
  await expect(exchange(code, { redirect_uri: callback })).rejects.toMatchObject(refused);
  await expect(exchange(code, {}, minutes(6))).rejects.toMatchObject(refused);
  const { access_token } = await exchange(code);
  await expect(identifyCaller(db, bearer(access_token), now, "agent")).resolves.toBeDefined();

  await expect(exchange(code)).rejects.toMatchObject(refused);

  await expect(identifyCaller(db, bearer(access_token), now, "agent")).rejects.toMatchObject({
    status: 401,
  });
  expect(await listConnections(db, userId, now)).toEqual([]);
});

test("two exchanges of one code at the same moment leave no working token behind", async () => {
  const { db, approve, exchange } = await connected();
  const code = codeIn(await approve());

  const answers = await Promise.allSettled([exchange(code), exchange(code)]);

  const given = answers.flatMap((answer) => (answer.status === "fulfilled" ? [answer.value] : []));
  expect(given).toHaveLength(1);
  for (const { access_token } of given) {
    await expect(identifyCaller(db, bearer(access_token), now, "agent")).rejects.toMatchObject({
      status: 401,
    });
  }
});

test("a refresh gives new tokens; one that was used long ago ends the connection", async () => {
  const { db, approve, exchange, refresh } = await connected();
  const first = await exchange(codeIn(await approve()));

  const second = await refresh(first.refresh_token, minutes(60));
  const again = await refresh(first.refresh_token, minutes(60.5));

  for (const { access_token } of [second, again]) {
    await expect(
      identifyCaller(db, bearer(access_token), minutes(61), "agent"),
    ).resolves.toBeDefined();
  }
  await expect(refresh(first.refresh_token, minutes(70))).rejects.toMatchObject({
    error: "invalid_grant",
  });
  await expect(
    identifyCaller(db, bearer(second.access_token), minutes(70), "agent"),
  ).rejects.toMatchObject({ status: 401 });
});

test("an app with a secret has to show it, in the header or in the form", async () => {
  const { app, approve, exchange, depsAt } = await connected({
    token_endpoint_auth_method: "client_secret_basic",
  });
  const secret = app.client_secret ?? "";
  const code = codeIn(await approve());

  await expect(exchange(code)).rejects.toMatchObject({ error: "invalid_client", status: 401 });
  await expect(exchange(code, { client_secret: `${secret}x` })).rejects.toMatchObject({
    status: 401,
  });
  const tokens = await exchange(code, { client_secret: secret });
  const headers = new Headers({ authorization: `Basic ${btoa(`${app.client_id}:${secret}`)}` });
  const form = { grant_type: "refresh_token", refresh_token: tokens.refresh_token };
  await expect(
    exchangeForTokens(depsAt(now), headers, new URLSearchParams(form)),
  ).resolves.toMatchObject({ token_type: "Bearer", expires_in: 3600 });
});

test("an app gives its token back, which ends the connection; the token of another app stays", async () => {
  const { db, app, depsAt, approve, exchange } = await connected();
  const other = (await registerClient(depsAt(now), {
    redirect_uris: [callback],
    token_endpoint_auth_method: "none",
  })) as Registered;
  const { access_token, refresh_token } = await exchange(codeIn(await approve()));
  const give = (clientId: string) =>
    revokeToken(
      depsAt(now),
      new Headers(),
      new URLSearchParams({ client_id: clientId, token: refresh_token }),
    );

  await give(other.client_id);
  await expect(identifyCaller(db, bearer(access_token), now, "agent")).resolves.toBeDefined();
  await give(app.client_id);
  await expect(identifyCaller(db, bearer(access_token), now, "agent")).rejects.toMatchObject({
    status: 401,
  });
});

test("a request that is not as it should be never leads to the address of the app", async () => {
  const { ask } = await connected();

  expect(await ask({ client_id: "unknown" })).toEqual({ problem: "app" });
  expect(await ask({ client_id: "https://app.example.com/client.json" })).toEqual({
    problem: "app",
  });
  expect(await ask({ redirect_uri: "https://evil.example/" })).toEqual({ problem: "address" });
  expect(await ask({ response_type: "token" })).toEqual({ problem: "request" });
  expect(await ask({ code_challenge_method: "plain" })).toEqual({ problem: "request" });
  expect(await ask({ code_challenge: "short" })).toEqual({ problem: "request" });
  expect(await ask({ resource: "https://other.example/mcp" })).toEqual({ problem: "server" });
});

test("an app is known by the document at its address, which is read again after a day", async () => {
  const { db, depsAt } = await visit();
  const clientId = "https://app.example.com/client.json";
  let reads = 0;
  const readPage = async () => {
    reads += 1;
    const redirect_uris = [`https://app.example.com/${reads}`];
    return { status: 200, text: JSON.stringify({ client_id: clientId, redirect_uris }) };
  };
  const ask = async (at: Date, part: number) =>
    askToConnect(
      { ...depsAt(at), readPage },
      new URLSearchParams({
        client_id: clientId,
        redirect_uri: `https://app.example.com/${part}`,
        response_type: "code",
        code_challenge: await hashToken("x"),
        code_challenge_method: "S256",
      }),
    );

  expect(await ask(now, 1)).toHaveProperty("request");
  expect(await ask(minutes(60), 1)).toHaveProperty("request");
  expect(reads).toBe(1);
  expect(await ask(minutes(25 * 60), 1)).toEqual({ problem: "address" });
  expect(await ask(minutes(25 * 60), 2)).toHaveProperty("request");
  expect(reads).toBe(2);
  expect(db).toBeDefined();
});

test("apps cannot be registered without end from one network", async () => {
  const { depsAt } = await visit();
  const register = () => registerClient(depsAt(now), { redirect_uris: [callback] });

  for (let count = 0; count < 30; count++) await register();

  await expect(register()).rejects.toMatchObject({ status: 429 });
});

test("a network that is refused does not use up what the others share", async () => {
  const { depsAt } = await visit();
  const register = (network: string) =>
    registerClient({ ...depsAt(now), network }, { redirect_uris: [callback] });
  const flood = async () => {
    for (let count = 0; count < 700; count++) {
      await register("203.0.113.9").catch(() => null);
    }
  };

  await flood();

  await expect(register("198.51.100.7")).resolves.toHaveProperty("client_id");
});

test("a terminal logs in with a code that a person approves, once", async () => {
  const { db, userId, depsAt, deciding, choice } = await visit();
  const login = await startLogin(depsAt(now), { name: "tessera on laptop" });
  const collect = (at: Date = now) => collectLogin(depsAt(at), { device: login.device });

  expect(login.code).toMatch(/^[B-Z]{4}-[B-Z]{4}$/);
  expect(login.page).toBe(`${origin}/device?code=${login.code}`);
  expect(await collect()).toEqual({ status: "pending" });
  expect(await readLogin(deciding(), ` ${login.code.toLowerCase().replace("-", " ")}`)).toEqual({
    name: "tessera on laptop",
    scopes: ["read", "write", "translate"],
    code: login.code,
  });
  await decideLogin(deciding(), login.code, choice);
  await expect(readLogin(deciding(), login.code)).rejects.toMatchObject({ status: 404 });
  const answers = await Promise.all([collect(), collect()]);

  const approved = answers.filter((answer) => answer.status === "approved");
  expect(approved).toHaveLength(1);
  const token = approved[0]?.status === "approved" ? approved[0].token : "";
  for (const door of ["api", "agent"] as const) {
    expect(await identifyCaller(db, bearer(token), now, door)).toMatchObject({
      kind: "person",
      userId,
      scopes: ["read", "translate"],
    });
  }
  expect(await collect()).toEqual({ status: "expired" });
});

test("a login that is denied or too old gives nothing", async () => {
  const { depsAt, deciding, choice } = await visit();
  const denied = await startLogin(depsAt(now), { name: "a" });
  const old = await startLogin(depsAt(now), { name: "b" });

  await decideLogin(deciding(), denied.code, null);

  expect(await collectLogin(depsAt(now), { device: denied.device })).toEqual({ status: "denied" });
  expect(await collectLogin(depsAt(minutes(16)), { device: old.device })).toEqual({
    status: "expired",
  });
  await expect(decideLogin(deciding(minutes(16)), old.code, choice)).rejects.toMatchObject({
    status: 404,
  });
});

test("a person cannot try codes without end", async () => {
  const { deciding } = await visit();

  for (let count = 0; count < 30; count++) {
    await expect(readLogin(deciding(), "BBBB-BBBB")).rejects.toMatchObject({ status: 404 });
  }

  await expect(readLogin(deciding(), "BBBB-BBBB")).rejects.toMatchObject({ status: 429 });
});

async function loggedIn() {
  const visited = await visit();
  const { depsAt, deciding, choice } = visited;
  const login = await startLogin(depsAt(now), { name: "a" });
  await decideLogin(deciding(), login.code, choice);
  const state = await collectLogin(depsAt(now), { device: login.device });
  if (state.status !== "approved") throw new Error(state.status);
  return { ...visited, token: state.token };
}

test("a login stays as long as it is used within ninety days, and then is forgotten", async () => {
  const { db, userId, token } = await loggedIn();
  const days = (count: number) => minutes(count * 24 * 60);

  await identifyCaller(db, bearer(token), days(80));
  await identifyCaller(db, bearer(token), days(160));

  await expect(identifyCaller(db, bearer(token), days(251))).rejects.toMatchObject({ status: 401 });
  await forgetConnections(db, days(251));
  expect(await listConnections(db, userId, now)).toEqual([]);
});

test("a person ends their own connections and no one else's, and leaving the workspace stops them", async () => {
  const { db, project, userId, token } = await loggedIn();
  const other = await addMember(db, project, "Linh", { role: "owner" });
  const [held] = await listConnections(db, userId, now);

  await expect(endConnection(db, other, held?.id ?? "")).rejects.toMatchObject({ status: 404 });
  await expect(identifyCaller(db, bearer(token), now)).resolves.toBeDefined();
  await db.delete(member);
  await expect(identifyCaller(db, bearer(token), now)).rejects.toMatchObject({ status: 401 });
});

test("a person who comes back to a workspace starts without their old connections", async () => {
  const { db, project, userId, token } = await loggedIn();
  await db.delete(member);
  await db.insert(member).values({
    id: crypto.randomUUID(),
    organizationId: project.workspaceId,
    userId,
    role: "owner",
    createdAt: minutes(5),
  });

  await expect(identifyCaller(db, bearer(token), minutes(6))).rejects.toMatchObject({
    status: 401,
  });
  expect(await listConnections(db, userId, minutes(6))).toEqual([]);
  await forgetConnections(db, minutes(6));
  expect(await db.select().from(connection)).toEqual([]);
});

test("an app that is used is not forgotten, however long ago it registered", async () => {
  const { db, ask, approve, exchange, app } = await connected();
  const days = (count: number) => minutes(count * 24 * 60);
  const tokens = await exchange(codeIn(await approve()));
  const held = async () =>
    (await db.select().from(connectedClient)).map(({ id, lastUsedAt }) => ({ id, lastUsedAt }));
  await db.update(connectedClient).set({ lastUsedAt: days(-100) });

  await identifyCaller(db, bearer(tokens.access_token), minutes(1), "agent");
  expect(await held()).toEqual([{ id: app.client_id, lastUsedAt: minutes(1) }]);

  await db.update(connectedClient).set({ lastUsedAt: days(-100) });
  await ask();
  expect(await held()).toEqual([{ id: app.client_id, lastUsedAt: now }]);
});
