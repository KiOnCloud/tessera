import { and, desc, eq, exists, gt, inArray, isNull, lt, lte, not, or, sql } from "drizzle-orm";
import { KEY_SCOPES, type KeyScope } from "../authz";
import {
  CONNECTION_TOKEN_KINDS,
  type ConnectionTokenKind,
  connectedClient,
  connection,
  connectionRequest,
  connectionToken,
  deviceLogin,
  member,
  workspace,
} from "../db/schema";
import type { Db } from "../platform";
import { Refusal } from "../refusal";
import { hashToken, randomToken } from "../secret-token";

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export const CODE_MARK = "tsd_";
export const ACCESS_MARK = "tso_";
export const REFRESH_MARK = "tsf_";
export const COMMAND_MARK = "tsp_";

const MARKS: Readonly<Record<ConnectionTokenKind, string>> = {
  code: CODE_MARK,
  access: ACCESS_MARK,
  refresh: REFRESH_MARK,
  command: COMMAND_MARK,
};

export const LIFETIMES_MS: Readonly<Record<ConnectionTokenKind, number>> = {
  code: 5 * MINUTE_MS,
  access: HOUR_MS,
  refresh: 30 * DAY_MS,
  command: 90 * DAY_MS,
};

export const REQUEST_LIFETIME_MS = 10 * MINUTE_MS;
export const DEVICE_LIFETIME_MS = 15 * MINUTE_MS;
const REFRESH_AGAIN_MS = MINUTE_MS;
const SPENT_KEPT_MS = 7 * DAY_MS;
const UNUSED_CLIENT_KEPT_MS = 90 * DAY_MS;
const USE_NOTED_EVERY_MS = HOUR_MS;
const MAX_CONNECTIONS = 50;

export type Client = {
  id: string;
  kind: "registered" | "document";
  name: string;
  redirectUris: string[];
  secretHash: string | null;
  checkedAt: Date;
};

const after = (now: Date, milliseconds: number) => new Date(now.getTime() + milliseconds);

const madeAsMember = (db: Db) =>
  exists(
    db
      .select({ one: sql`1` })
      .from(member)
      .where(
        and(
          eq(member.userId, connection.userId),
          eq(member.organizationId, connection.workspaceId),
          lte(member.createdAt, connection.createdAt),
        ),
      ),
  );

const mintToken = async (kind: ConnectionTokenKind) => {
  const token = `${MARKS[kind]}${randomToken()}`;
  return { token, hash: await hashToken(token) };
};

export async function findClient(db: Db, clientId: string): Promise<Client | null> {
  const [row] = await db
    .select({
      id: connectedClient.id,
      kind: connectedClient.kind,
      name: connectedClient.name,
      redirectUris: connectedClient.redirectUris,
      secretHash: connectedClient.secretHash,
      checkedAt: connectedClient.checkedAt,
    })
    .from(connectedClient)
    .where(eq(connectedClient.id, clientId));
  return row ?? null;
}

export async function saveClient(db: Db, client: Client, now: Date): Promise<void> {
  const { name, redirectUris, checkedAt } = client;
  await db
    .insert(connectedClient)
    .values({ ...client, lastUsedAt: now })
    .onConflictDoUpdate({
      target: connectedClient.id,
      set: { name, redirectUris, checkedAt, lastUsedAt: now },
    });
}

export type ConnectionRequest = {
  clientId: string;
  redirectUri: string;
  scopes: KeyScope[];
  state: string | null;
  codeChallenge: string;
};

export async function saveRequest(
  db: Db,
  request: ConnectionRequest,
  now: Date,
): Promise<{ id: string }> {
  const id = randomToken();
  await db.batch([
    db.insert(connectionRequest).values({
      ...request,
      idHash: await hashToken(id),
      expiresAt: after(now, REQUEST_LIFETIME_MS),
    }),
    db
      .update(connectedClient)
      .set({ lastUsedAt: now })
      .where(eq(connectedClient.id, request.clientId)),
  ]);
  return { id };
}

const liveRequest = (idHash: string, now: Date) =>
  and(eq(connectionRequest.idHash, idHash), gt(connectionRequest.expiresAt, now));

export async function findRequest(
  db: Db,
  requestId: string,
  now: Date,
): Promise<ConnectionRequest & { clientName: string }> {
  const [row] = await db
    .select({
      clientId: connectionRequest.clientId,
      clientName: connectedClient.name,
      redirectUri: connectionRequest.redirectUri,
      scopes: connectionRequest.scopes,
      state: connectionRequest.state,
      codeChallenge: connectionRequest.codeChallenge,
    })
    .from(connectionRequest)
    .innerJoin(connectedClient, eq(connectedClient.id, connectionRequest.clientId))
    .where(liveRequest(await hashToken(requestId), now));
  if (row === undefined) throw new Refusal(410, "refusal.connectExpired");
  return row;
}

export type Approver = { userId: string; workspaceId: string; scopes: readonly KeyScope[] };

const narrowed = (asked: readonly KeyScope[], allowed: readonly KeyScope[]) => {
  const scopes = KEY_SCOPES.filter((scope) => asked.includes(scope) && allowed.includes(scope));
  if (scopes.length === 0) throw new Refusal(400, "refusal.keyScopes");
  return scopes;
};

export async function requireRoomForConnection(db: Db, userId: string): Promise<void> {
  const held = await db
    .select({ id: connection.id })
    .from(connection)
    .where(eq(connection.userId, userId))
    .limit(MAX_CONNECTIONS);
  if (held.length >= MAX_CONNECTIONS) {
    throw new Refusal(409, "refusal.tooManyConnections", { max: MAX_CONNECTIONS });
  }
}

export async function approveRequest(
  db: Db,
  requestId: string,
  by: Approver,
  now: Date,
): Promise<{ code: string; request: ConnectionRequest }> {
  const request = await findRequest(db, requestId, now);
  await requireRoomForConnection(db, by.userId);
  const scopes = narrowed(request.scopes, by.scopes);
  const idHash = await hashToken(requestId);
  const connectionId = crypto.randomUUID();
  const { token, hash } = await mintToken("code");
  const made = exists(
    db.select({ one: sql`1` }).from(connection).where(eq(connection.id, connectionId)),
  );
  const [created] = await db.batch([
    db
      .insert(connection)
      .select(
        sql`select ${connectionId}, ${by.userId}, ${by.workspaceId}, ${connectionRequest.clientId},
          ${request.clientName}, ${JSON.stringify(scopes)}, ${now.getTime()}, null
        from ${connectionRequest} where ${liveRequest(idHash, now)}`,
      )
      .returning({ id: connection.id }),
    db.insert(connectionToken).select(
      sql`select ${hash}, ${connectionId}, 'code', ${request.redirectUri},
        ${request.codeChallenge}, ${after(now, LIFETIMES_MS.code).getTime()}, null, null
      where ${made}`,
    ),
    db.delete(connectionRequest).where(eq(connectionRequest.idHash, idHash)),
  ]);
  if (created.length === 0) throw new Refusal(410, "refusal.connectExpired");
  return { code: token, request };
}

export async function dropRequest(db: Db, requestId: string): Promise<void> {
  await db
    .delete(connectionRequest)
    .where(eq(connectionRequest.idHash, await hashToken(requestId)));
}

export type HeldToken = {
  hash: string;
  kind: ConnectionTokenKind;
  connectionId: string;
  clientId: string | null;
  redirectUri: string | null;
  codeChallenge: string | null;
  scopes: KeyScope[];
  expiresAt: Date;
  spentAt: Date | null;
};

export async function findToken(
  db: Db,
  token: string,
  kinds: readonly ConnectionTokenKind[] = CONNECTION_TOKEN_KINDS,
): Promise<HeldToken | null> {
  const [row] = await db
    .select({
      hash: connectionToken.hash,
      kind: connectionToken.kind,
      connectionId: connectionToken.connectionId,
      clientId: connection.clientId,
      redirectUri: connectionToken.redirectUri,
      codeChallenge: connectionToken.codeChallenge,
      scopes: connection.scopes,
      expiresAt: connectionToken.expiresAt,
      spentAt: connectionToken.spentAt,
    })
    .from(connectionToken)
    .innerJoin(connection, eq(connection.id, connectionToken.connectionId))
    .where(
      and(eq(connectionToken.hash, await hashToken(token)), inArray(connectionToken.kind, kinds)),
    );
  return row ?? null;
}

export type TokenPair = { access: string; refresh: string };

export async function spendForTokens(
  db: Db,
  held: HeldToken,
  now: Date,
): Promise<TokenPair | null> {
  const claim = crypto.randomUUID();
  const [access, refresh] = await Promise.all([mintToken("access"), mintToken("refresh")]);
  const spent = and(
    eq(connectionToken.hash, held.hash),
    held.kind === "code"
      ? eq(connectionToken.spentBy, claim)
      : gt(connectionToken.spentAt, after(now, -REFRESH_AGAIN_MS)),
  );
  const insertOf = (kind: "access" | "refresh", hash: string) =>
    db
      .insert(connectionToken)
      .select(
        sql`select ${hash}, ${connectionToken.connectionId}, ${kind}, null, null,
          ${after(now, LIFETIMES_MS[kind]).getTime()}, null, null
        from ${connectionToken} where ${spent}`,
      )
      .returning({ hash: connectionToken.hash });
  const [, made] = await db.batch([
    db
      .update(connectionToken)
      .set({ spentAt: now, spentBy: claim })
      .where(and(eq(connectionToken.hash, held.hash), isNull(connectionToken.spentAt))),
    insertOf("access", access.hash),
    insertOf("refresh", refresh.hash),
  ]);
  return made.length === 0 ? null : { access: access.token, refresh: refresh.token };
}

export async function dropConnection(db: Db, connectionId: string): Promise<void> {
  await db.delete(connection).where(eq(connection.id, connectionId));
}

export type LiveConnection = {
  id: string;
  name: string;
  userId: string;
  workspaceId: string;
  scopes: KeyScope[];
  lastUsedAt: Date | null;
  token: { hash: string; kind: ConnectionTokenKind };
};

export async function findConnectionByToken(
  db: Db,
  token: string,
  now: Date,
): Promise<LiveConnection | null> {
  const [row] = await db
    .select({
      id: connection.id,
      name: connection.name,
      userId: connection.userId,
      workspaceId: connection.workspaceId,
      scopes: connection.scopes,
      lastUsedAt: connection.lastUsedAt,
      token: { hash: connectionToken.hash, kind: connectionToken.kind },
    })
    .from(connectionToken)
    .innerJoin(connection, eq(connection.id, connectionToken.connectionId))
    .where(
      and(
        eq(connectionToken.hash, await hashToken(token)),
        inArray(connectionToken.kind, ["access", "command"]),
        gt(connectionToken.expiresAt, now),
        madeAsMember(db),
      ),
    );
  return row ?? null;
}

export async function noteConnectionUse(db: Db, used: LiveConnection, now: Date): Promise<void> {
  const noted = used.lastUsedAt?.getTime() ?? 0;
  if (now.getTime() - noted < USE_NOTED_EVERY_MS) return;
  await db.batch([
    db.update(connection).set({ lastUsedAt: now }).where(eq(connection.id, used.id)),
    db
      .update(connectionToken)
      .set({ expiresAt: after(now, LIFETIMES_MS.command) })
      .where(and(eq(connectionToken.hash, used.token.hash), eq(connectionToken.kind, "command"))),
    db
      .update(connectedClient)
      .set({ lastUsedAt: now })
      .where(
        inArray(
          connectedClient.id,
          db.select({ id: connection.clientId }).from(connection).where(eq(connection.id, used.id)),
        ),
      ),
  ]);
}

export type ConnectionView = {
  id: string;
  name: string;
  workspace: string;
  scopes: KeyScope[];
  command: boolean;
  createdAt: number;
  lastUsedAt: number | null;
};

export async function listConnections(
  db: Db,
  userId: string,
  now: Date,
): Promise<ConnectionView[]> {
  const usable = exists(
    db
      .select({ one: sql`1` })
      .from(connectionToken)
      .where(
        and(
          eq(connectionToken.connectionId, connection.id),
          isNull(connectionToken.spentAt),
          gt(connectionToken.expiresAt, now),
        ),
      ),
  );
  const rows = await db
    .select({
      id: connection.id,
      name: connection.name,
      workspace: workspace.name,
      scopes: connection.scopes,
      clientId: connection.clientId,
      createdAt: connection.createdAt,
      lastUsedAt: connection.lastUsedAt,
    })
    .from(connection)
    .innerJoin(workspace, eq(workspace.id, connection.workspaceId))
    .where(and(eq(connection.userId, userId), usable, madeAsMember(db)))
    .orderBy(desc(connection.createdAt), connection.id);
  return rows.map(({ clientId, createdAt, lastUsedAt, ...row }) => ({
    ...row,
    command: clientId === null,
    createdAt: createdAt.getTime(),
    lastUsedAt: lastUsedAt?.getTime() ?? null,
  }));
}

export async function endConnection(db: Db, userId: string, connectionId: string): Promise<void> {
  const ended = await db
    .delete(connection)
    .where(and(eq(connection.id, connectionId), eq(connection.userId, userId)))
    .returning({ id: connection.id });
  if (ended.length === 0) throw new Refusal(404, "refusal.connectionGone");
}

export type DeviceRequest = { userCode: string; name: string; scopes: KeyScope[] };

export async function saveDeviceLogin(
  db: Db,
  request: DeviceRequest,
  now: Date,
): Promise<{ deviceToken: string } | null> {
  const deviceToken = randomToken();
  const saved = await db
    .insert(deviceLogin)
    .values({
      ...request,
      deviceHash: await hashToken(deviceToken),
      expiresAt: after(now, DEVICE_LIFETIME_MS),
    })
    .onConflictDoNothing()
    .returning({ userCode: deviceLogin.userCode });
  return saved.length === 0 ? null : { deviceToken };
}

const openDevice = (userCode: string, now: Date) =>
  and(
    eq(deviceLogin.userCode, userCode),
    eq(deviceLogin.status, "pending"),
    gt(deviceLogin.expiresAt, now),
  );

export async function findDeviceLogin(db: Db, userCode: string, now: Date): Promise<DeviceRequest> {
  const [row] = await db
    .select({
      userCode: deviceLogin.userCode,
      name: deviceLogin.name,
      scopes: deviceLogin.scopes,
    })
    .from(deviceLogin)
    .where(openDevice(userCode, now));
  if (row === undefined) throw new Refusal(404, "refusal.deviceCodeUnknown");
  return row;
}

export async function decideDeviceLogin(
  db: Db,
  userCode: string,
  decision: Approver | null,
  now: Date,
): Promise<void> {
  const request = await findDeviceLogin(db, userCode, now);
  if (decision !== null) await requireRoomForConnection(db, decision.userId);
  const decided = await db
    .update(deviceLogin)
    .set(
      decision === null
        ? { status: "denied" }
        : {
            status: "approved",
            userId: decision.userId,
            workspaceId: decision.workspaceId,
            scopes: narrowed(request.scopes, decision.scopes),
          },
    )
    .where(openDevice(userCode, now))
    .returning({ userCode: deviceLogin.userCode });
  if (decided.length === 0) throw new Refusal(404, "refusal.deviceCodeUnknown");
}

export type DeviceAnswer =
  { status: "pending" | "denied" | "expired" } | { status: "approved"; token: string };

export async function collectDeviceLogin(
  db: Db,
  deviceToken: string,
  now: Date,
): Promise<DeviceAnswer> {
  const deviceHash = await hashToken(deviceToken);
  const connectionId = crypto.randomUUID();
  const { token, hash } = await mintToken("command");
  const approved = and(
    eq(deviceLogin.deviceHash, deviceHash),
    eq(deviceLogin.status, "approved"),
    gt(deviceLogin.expiresAt, now),
  );
  const [made] = await db.batch([
    db
      .insert(connection)
      .select(
        sql`select ${connectionId}, ${deviceLogin.userId}, ${deviceLogin.workspaceId}, null,
          ${deviceLogin.name}, ${deviceLogin.scopes}, ${now.getTime()}, null
        from ${deviceLogin} where ${approved}`,
      )
      .returning({ id: connection.id }),
    db.insert(connectionToken).select(
      sql`select ${hash}, ${connection.id}, 'command', null, null,
        ${after(now, LIFETIMES_MS.command).getTime()}, null, null
      from ${connection} where ${eq(connection.id, connectionId)}`,
    ),
    db.delete(deviceLogin).where(approved),
  ]);
  if (made.length > 0) return { status: "approved", token };
  const [left] = await db
    .select({ status: deviceLogin.status })
    .from(deviceLogin)
    .where(and(eq(deviceLogin.deviceHash, deviceHash), gt(deviceLogin.expiresAt, now)));
  if (left === undefined) return { status: "expired" };
  return { status: left.status === "denied" ? "denied" : "pending" };
}

export async function forgetConnections(db: Db, now: Date): Promise<void> {
  const tokensOf = db
    .select({ one: sql`1` })
    .from(connectionToken)
    .where(eq(connectionToken.connectionId, connection.id));
  const connectionsOf = db
    .select({ one: sql`1` })
    .from(connection)
    .where(eq(connection.clientId, connectedClient.id));
  await db.batch([
    db.delete(connectionRequest).where(lt(connectionRequest.expiresAt, now)),
    db.delete(deviceLogin).where(lt(deviceLogin.expiresAt, now)),
    db
      .delete(connectionToken)
      .where(
        or(
          lt(connectionToken.expiresAt, now),
          lt(connectionToken.spentAt, after(now, -SPENT_KEPT_MS)),
        ),
      ),
    db.delete(connection).where(or(not(exists(tokensOf)), not(madeAsMember(db)))),
    db
      .delete(connectedClient)
      .where(
        and(
          lt(connectedClient.lastUsedAt, after(now, -UNUSED_CLIENT_KEPT_MS)),
          not(exists(connectionsOf)),
        ),
      ),
  ]);
}
