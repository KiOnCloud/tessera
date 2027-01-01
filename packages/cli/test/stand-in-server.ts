import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { ApiProofreadRequest } from "@tessera/core/api";
import {
  type ApiChecks,
  type ApiCommentRequest,
  type ApiEntries,
  type ApiImport,
  type ApiImportRequest,
  type ApiLoginState,
  type ApiMemoryImportRequest,
  type ApiNotification,
  type ApiPublication,
  type ApiScreenshot,
  type ApiStatus,
  type ApiThread,
  MEMORY_PARTS_HEADER,
  type SourcePreview,
} from "@tessera/core/api";
import { adapterFor } from "@tessera/core/formats/detect";
import { diffSource } from "@tessera/core/formats/diff";
import { fileAdapterFor } from "@tessera/core/formats/file-adapters";
import { fileOfBody } from "@tessera/core/formats/file-body";
import {
  DEFAULT_LAYOUT,
  type Entry,
  FormatError,
  type FormatId,
  isFileFormatId,
} from "@tessera/core/formats/types";
import { readTmx } from "@tessera/core/memory/tmx";

export type Tile = { text: string; status: "review" | "approved" };

export type SeenRequest = {
  method: string;
  path: string;
  authorization: string | undefined;
  body: unknown;
};

export type AgentAnswer = { status?: number; body?: unknown; headers?: Record<string, string> };

export type StandIn = {
  url: string;
  key: string;
  project: ApiStatus["project"];
  keys: Map<string, string>;
  tiles: Map<string, Map<string, Tile>>;
  requests: SeenRequest[];
  limited: boolean;
  memory: string[];
  checks: ApiChecks[];
  unread: number;
  reads: unknown[];
  screenshots: ApiScreenshot[];
  publications: ApiPublication[];
  threads: ApiThread[];
  logins: ApiLoginState[];
  notifications: ApiNotification[];
  answerAgent: (body: unknown, headers: IncomingMessage["headers"]) => AgentAnswer;
  translate(lang: string, name: string, text: string, status: Tile["status"]): void;
  close(): Promise<void>;
};

const ROUTE =
  /^\/api\/v1\/projects\/([^/]+)\/(status|import|export|entries|memory|checks|comments|keys|publications)(?:\/([^/]+)(?:\/(?:screenshots|publish|versions(?:\/(\d+)\/live)?))?)?$/;

async function bodyOf(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  if (request.headers["content-type"]?.startsWith("image/") === true) {
    return { type: request.headers["content-type"], size: Buffer.concat(chunks).byteLength };
  }
  const text = Buffer.concat(chunks).toString("utf8");
  return text === "" ? null : JSON.parse(text);
}

function answerPublications(
  server: StandIn,
  response: ServerResponse,
  method: string,
  id: string | undefined,
  version: string | undefined,
): void {
  const at = server.publications.findIndex((publication) => publication.id === id);
  const found = server.publications[at];
  if (found === undefined) {
    send(response, 200, { publications: server.publications });
    return;
  }
  if (method === "GET") {
    const versions = Array.from({ length: found.latestVersion }, (_, index) => ({
      number: found.latestVersion - index,
      live: found.latestVersion - index === found.liveVersion,
      createdAt: "2026-03-01T09:00:00.000Z",
      by: "automatic",
      texts: found.texts,
      bytes: 10,
      files: found.files.length,
      changedFiles: [],
    }));
    send(response, 200, { versions });
    return;
  }
  const latestVersion = found.latestVersion + (version === undefined ? 1 : 0);
  const liveVersion = version === undefined ? latestVersion : Number(version);
  const changed = { ...found, latestVersion, liveVersion, waiting: false };
  server.publications[at] = changed;
  send(response, 200, changed);
}

function send(response: ServerResponse, status: number, body: unknown, headers = {}): void {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  const type = typeof body === "string" ? "application/json; charset=utf-8" : "application/json";
  response.writeHead(status, { "content-type": type, ...headers });
  response.end(text);
}

function statusOf(server: StandIn): ApiStatus {
  const total = server.keys.size;
  return {
    project: server.project,
    keys: total,
    coverage: server.project.languages.map((lang) => {
      const tiles = [...(server.tiles.get(lang) ?? [])]
        .filter(([name]) => server.keys.has(name))
        .map(([, tile]) => tile);
      const approved = tiles.filter((tile) => tile.status === "approved").length;
      return {
        lang,
        total,
        approved,
        review: tiles.length - approved,
        missing: total - tiles.length,
        percent: total === 0 ? 0 : Math.round((approved / total) * 100),
      };
    }),
  };
}

function importInto(server: StandIn, file: ApiImportRequest, dryRun: boolean): ApiImport {
  const format: FormatId = file.format ?? server.project.fileFormat;
  const { sourceLang } = server.project;
  const { entries } = fileAdapterFor(format).read(fileOfBody(file), {
    lang: sourceLang,
    sourceLang,
  });
  const known = [...server.keys].map(([name, sourceText]) => ({
    name,
    sourceText,
    context: null,
    live: true,
  }));
  const diff = diffSource(entries, known);
  if (dryRun) {
    const preview: SourcePreview = {
      kind: "source",
      filename: file.filename,
      format,
      exportsAs: server.project.fileFormat,
      reformatted: false,
      locale: null,
      namespace: "default",
      added: { total: diff.added.length, items: diff.added.slice(0, 100) },
      changed: { total: diff.changed.length, items: diff.changed.slice(0, 100) },
      removed: { total: diff.removed.length, items: diff.removed.slice(0, 100) },
      contextChanged: 0,
      unchanged: diff.unchanged,
      layoutChanged: false,
      losses: { total: 0, items: [] },
    };
    return { dryRun: true, preview };
  }
  const deleteRemoved = file.kind === "source" && file.deleteRemoved === true;
  let sentBackToReview = 0;
  for (const change of diff.changed) {
    for (const tiles of server.tiles.values()) {
      const tile = tiles.get(change.name);
      if (tile?.status === "approved") {
        tile.status = "review";
        sentBackToReview += 1;
      }
    }
  }
  const kept = deleteRemoved ? [] : diff.removed.map((name) => [name, server.keys.get(name) ?? ""]);
  server.keys = new Map([...entries.map((entry) => [entry.name, entry.text]), ...kept] as [
    string,
    string,
  ][]);
  if (deleteRemoved) {
    for (const tiles of server.tiles.values()) {
      for (const name of diff.removed) tiles.delete(name);
    }
  }
  return {
    dryRun: false,
    result: {
      kind: "source",
      added: diff.added.length,
      changed: diff.changed.length,
      contextChanged: 0,
      deleted: deleteRemoved ? diff.removed.length : 0,
      sentBackToReview,
      filledFromMemory: 0,
    },
  };
}

function answerComments(
  server: StandIn,
  response: ServerResponse,
  method: string,
  threadId: string | undefined,
  query: URLSearchParams,
  body: unknown,
): void {
  if (method === "GET") {
    const at = Number(query.get("cursor") ?? "0");
    const lang = query.get("lang");
    const wanted = server.threads.filter(
      (thread) =>
        (query.get("state") === "all" || thread.open) && (lang === null || thread.lang === lang),
    );
    const nextCursor = at + 1 < wanted.length ? String(at + 1) : null;
    send(response, 200, { threads: wanted.slice(at, at + 1), nextCursor });
    return;
  }
  const said = body as ApiCommentRequest & { open?: boolean };
  const wantedId = threadId ?? said.thread;
  const found = server.threads.find(({ id }) => id === wantedId);
  if (wantedId !== undefined && found === undefined) {
    send(response, 404, { error: "This comment does not exist, or it was deleted." });
    return;
  }
  if (method === "PATCH" && found !== undefined) {
    found.open = said.open === true;
    send(response, 200, found);
    return;
  }
  const thread: ApiThread = found ?? {
    id: `t${server.threads.length + 1}`,
    key: said.key ?? "",
    namespace: said.namespace ?? "default",
    lang: said.lang ?? null,
    open: true,
    comments: [],
  };
  const commentId = `${thread.id}-${thread.comments.length + 1}`;
  thread.comments.push({
    id: commentId,
    author: { kind: "key", name: "CI" },
    text: said.text,
    createdAt: "2026-03-01T09:00:00.000Z",
    editedAt: null,
  });
  if (found === undefined) server.threads.push(thread);
  send(response, 201, { commentId, thread });
}

const LOGIN = {
  device: "device-1",
  code: "BCDF-GHJK",
  page: "https://tessera.example/device?code=BCDF-GHJK",
  expiresInSeconds: 15,
  askAgainSeconds: 5,
};

function answerPersonal(
  server: StandIn,
  request: IncomingMessage,
  response: ServerResponse,
  path: string,
  body: unknown,
  query: URLSearchParams,
): boolean {
  const known = request.headers.authorization === `Bearer ${server.key}`;
  const personal: Record<string, () => void> = {
    "/api/v1/login/start": () => send(response, 200, LOGIN),
    "/api/v1/login/collect": () =>
      send(response, 200, server.logins.shift() ?? { status: "pending" }),
    "/api/v1/login/end": () =>
      known
        ? send(response, 200, { ended: true })
        : send(response, 401, { error: "This connection has ended." }),
    "/api/v1/inbox": () =>
      known
        ? send(response, 200, {
            more: false,
            notifications: server.notifications.filter(
              ({ read }) => query.get("unread") !== "true" || !read,
            ),
          })
        : send(response, 401, { error: "This connection has ended." }),
    "/api/v1/inbox/read": () => send(response, 200, { read: true }),
    "/mcp": () => {
      const { status = 200, body: answer, headers } = server.answerAgent(body, request.headers);
      if (answer === undefined) response.writeHead(status, headers).end();
      else send(response, status, answer, headers);
    },
  };
  const answer = Object.hasOwn(personal, path) ? personal[path] : undefined;
  answer?.();
  return answer !== undefined;
}

function entriesFrom(server: StandIn, query: URLSearchParams): Entry[] | null {
  const lang = query.get("lang") ?? "";
  if (lang === server.project.sourceLang) {
    return [...server.keys].map(([name, text]) => ({ name, text }));
  }
  if (!server.project.languages.includes(lang)) return null;
  const tiles = server.tiles.get(lang) ?? new Map<string, Tile>();
  const approvedOnly = query.get("approvedOnly") === "1";
  return [...server.keys.keys()].flatMap((name) => {
    const tile = tiles.get(name);
    if (tile === undefined || (approvedOnly && tile.status !== "approved")) return [];
    return [{ name, text: tile.text }];
  });
}

function exportFrom(server: StandIn, query: URLSearchParams): string | null {
  const entries = entriesFrom(server, query);
  const format = query.get("format");
  if (entries === null || !isFileFormatId(format)) return null;
  return adapterFor(format).serialize(entries, DEFAULT_LAYOUT);
}

export async function startStandIn(fileFormat: FormatId = "json-flat"): Promise<StandIn> {
  const server: StandIn = {
    url: "",
    key: "tsr_stand-in-key",
    project: {
      name: "Demo",
      slug: "demo",
      sourceLang: "en",
      fileFormat,
      languages: ["vi", "ja"],
      namespaces: ["default"],
      about: null,
      notes: {},
    },
    keys: new Map(),
    tiles: new Map(),
    requests: [],
    limited: false,
    memory: [],
    checks: [],
    unread: 0,
    reads: [],
    screenshots: [],
    publications: [],
    threads: [],
    logins: [],
    notifications: [],
    answerAgent: () => ({ status: 202 }),
    translate(lang, name, text, status) {
      const tiles = server.tiles.get(lang) ?? new Map<string, Tile>();
      tiles.set(name, { text, status });
      server.tiles.set(lang, tiles);
    },
    close: () => new Promise((resolve) => http.close(() => resolve())),
  };

  const http = createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url ?? "/", "http://stand-in");
      const body = await bodyOf(request);
      server.requests.push({
        method: request.method ?? "",
        path: `${url.pathname}${url.search}`,
        authorization: request.headers.authorization,
        body,
      });
      if (answerPersonal(server, request, response, url.pathname, body, url.searchParams)) return;
      const route = ROUTE.exec(url.pathname);
      if (route === null) {
        response.writeHead(404, { "content-type": "text/html" });
        response.end("<h1>Not Found</h1>");
        return;
      }
      if (request.headers.authorization !== `Bearer ${server.key}`) {
        send(response, 401, { error: "This API key is not valid. It may have been revoked." });
        return;
      }
      if (server.limited) {
        send(
          response,
          429,
          { error: "Too many requests with this API key. Try again in 30 seconds." },
          { "retry-after": "30" },
        );
        return;
      }
      if (decodeURIComponent(route[1] ?? "") !== server.project.slug) {
        send(response, 403, { error: "This API key belongs to another project." });
        return;
      }
      if (route[2] === "status") {
        send(response, 200, statusOf(server));
        return;
      }
      if (route[2] === "checks" && route[3] === "proofread") {
        server.reads.push(body);
        const { dryRun = false, skip = 0 } = body as ApiProofreadRequest;
        const isRead = !dryRun;
        const read = isRead ? Math.min(2, server.unread - skip) : 0;
        server.unread -= read;
        send(response, 200, {
          read,
          mistakes: 0,
          notRead: isRead && read === 0 ? server.unread - skip : 0,
          left: read === 0 && isRead ? 0 : server.unread - skip,
        });
        return;
      }
      if (route[2] === "checks") {
        const page = Number(url.searchParams.get("cursor") ?? "0");
        send(response, 200, server.checks[page] ?? { findings: [], checked: 0, nextCursor: null });
        return;
      }
      if (route[2] === "keys" && route[3] === undefined) {
        const name = url.searchParams.get("key") ?? "";
        send(response, 200, { keys: server.keys.has(name) ? [{ id: `id-of-${name}` }] : [] });
        return;
      }
      if (route[2] === "keys") {
        if (request.method === "POST") {
          const { type, size } = body as { type: ApiScreenshot["contentType"]; size: number };
          server.screenshots.unshift({
            id: `s${server.screenshots.length + 1}`,
            name: url.searchParams.get("filename") ?? "",
            contentType: type,
            size,
            width: 1,
            height: 1,
            description: null,
            createdAt: "2026-03-01T09:00:00.000Z",
          });
          send(response, 201, server.screenshots[0]);
          return;
        }
        send(response, 200, { screenshots: server.screenshots });
        return;
      }
      if (route[2] === "publications") {
        answerPublications(server, response, request.method ?? "", route[3], route[4]);
        return;
      }
      if (route[2] === "comments") {
        answerComments(server, response, request.method ?? "", route[3], url.searchParams, body);
        return;
      }
      if (route[2] === "memory") {
        if (request.method === "POST") {
          const file = body as ApiMemoryImportRequest;
          server.memory.push(file.text);
          const { units, skipped } = readTmx(file.text, server.project.sourceLang);
          const saved = units.reduce((sum, unit) => sum + unit.translations.length, 0);
          send(response, 200, { saved, skipped });
          return;
        }
        const part = Number(url.searchParams.get("part") ?? "1");
        send(response, 200, server.memory[part - 1] ?? "", {
          [MEMORY_PARTS_HEADER]: String(Math.max(1, server.memory.length)),
        });
        return;
      }
      if (route[2] === "entries") {
        const lang = url.searchParams.get("lang") ?? "";
        const entries = entriesFrom(server, url.searchParams) ?? [];
        send(response, 200, { lang, entries } satisfies ApiEntries);
        return;
      }
      if (route[2] === "export") {
        const text = exportFrom(server, url.searchParams);
        if (text === null) {
          send(response, 400, {
            error: `${url.searchParams.get("lang")} is not a language of ${server.project.name}.`,
          });
          return;
        }
        send(response, 200, text);
        return;
      }
      try {
        const dryRun = url.searchParams.get("dryRun") === "1";
        send(response, 200, importInto(server, body as ApiImportRequest, dryRun));
      } catch (error) {
        if (!(error instanceof FormatError)) throw error;
        send(response, 400, { error: error.message });
      }
    })();
  });
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  server.url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  return server;
}
