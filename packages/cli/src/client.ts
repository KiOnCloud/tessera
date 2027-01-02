import {
  type ApiChecks,
  type ApiCommentRequest,
  type ApiComments,
  type ApiEntries,
  type ApiImport,
  type ApiImportRequest,
  type ApiInbox,
  type ApiKeys,
  type ApiLogin,
  type ApiLoginState,
  type ApiMemoryImport,
  type ApiMemoryImportRequest,
  type ApiProofread,
  type ApiProofreadRequest,
  type ApiPublication,
  type ApiPublications,
  type ApiScreenshot,
  type ApiScreenshots,
  type ApiStatus,
  type ApiThread,
  type ApiThreadSaid,
  type ApiVersion,
  type ApiVersions,
  apiPath,
  MEMORY_PARTS_HEADER,
} from "@tessera/core/api";
import type { FormatId } from "@tessera/core/formats/types";
import type { PictureType } from "@tessera/core/picture";
import { CONFIG_FILE, KEY_VARIABLE } from "./config";
import { Failure } from "./context";
import type { Credential } from "./logins";

export type ClientSettings = {
  url: string;
  project: string;
  credential: Credential | null;
  fetch: typeof fetch;
  sleep: (milliseconds: number) => Promise<void>;
  onWait: (seconds: number) => void;
};

type CommentsQuery = { lang: string | undefined; all: boolean; cursor: string | null };
type ExportQuery = { approvedOnly: boolean; namespace: string };

export type Picture = { name: string; bytes: Uint8Array<ArrayBuffer>; type: PictureType };

export type Client = {
  status(): Promise<ApiStatus>;
  importFile(file: ApiImportRequest, options: { dryRun: boolean }): Promise<ApiImport>;
  exportLanguage(lang: string, options: ExportQuery & { format: FormatId }): Promise<string>;
  entries(lang: string, options: ExportQuery): Promise<ApiEntries["entries"]>;
  checks(lang: string | undefined, cursor: string | null): Promise<ApiChecks>;
  proofread(request: ApiProofreadRequest): Promise<ApiProofread>;
  keyId(key: string, namespace: string | undefined): Promise<string>;
  screenshots(keyId: string): Promise<ApiScreenshot[]>;
  addScreenshot(keyId: string, picture: Picture): Promise<ApiScreenshot>;
  publications(): Promise<ApiPublication[]>;
  publish(id: string): Promise<ApiPublication>;
  versions(id: string): Promise<ApiVersion[]>;
  goBackTo(id: string, version: number): Promise<ApiPublication>;
  importMemory(file: ApiMemoryImportRequest): Promise<ApiMemoryImport>;
  exportMemory(part: number): Promise<{ text: string; parts: number }>;
  comments(query: CommentsQuery): Promise<ApiComments>;
  comment(said: ApiCommentRequest): Promise<ApiThreadSaid>;
  openThread(threadId: string, open: boolean): Promise<ApiThread>;
  inbox(unread: boolean): Promise<ApiInbox>;
  markInboxRead(comments: readonly string[]): Promise<void>;
  startLogin(name: string): Promise<ApiLogin>;
  collectLogin(device: string): Promise<ApiLoginState>;
  endLogin(): Promise<void>;
};

const TIMEOUT_MS = 60_000;
const READING_TIMEOUT_MS = 300_000;
const TOO_MANY_REQUESTS = 429;
const MOST_WAITS = 3;
const LONGEST_WAIT_SECONDS = 60;

const ADVICE: Record<Credential["kind"], Record<number, string>> = {
  key: {
    401: ` Create a key in the project's Settings and set ${KEY_VARIABLE} to it.`,
    403: ` Check "project" in ${CONFIG_FILE}: a key works for the one project it was created in.`,
  },
  login: {
    401: " Run tessera login again.",
    404: ` Check "project" in ${CONFIG_FILE}, and that you chose its workspace when you logged in.`,
  },
};

const UNAUTHORIZED = 401;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const queryOf = (lang: string, { approvedOnly, namespace }: ExportQuery) =>
  new URLSearchParams({ lang, namespace, ...(approvedOnly ? { approvedOnly: "1" } : {}) });

function reasonOf(body: string): string | null {
  try {
    const parsed: unknown = JSON.parse(body);
    return isRecord(parsed) && typeof parsed.error === "string" ? parsed.error : null;
  } catch {
    return null;
  }
}

export function createClient(settings: ClientSettings): Client {
  const notTessera = (status: number) =>
    new Failure(
      `${settings.url} answered ${status}, but not as a Tessera server. Check "url" in ${CONFIG_FILE} or pass --url.`,
    );

  async function send(path: string, init: RequestInit, timeout: number): Promise<Response> {
    try {
      return await settings.fetch(`${settings.url}${path}`, {
        ...init,
        headers: {
          ...init.headers,
          ...(settings.credential === null
            ? {}
            : { authorization: `Bearer ${settings.credential.token}` }),
        },
        signal: AbortSignal.timeout(timeout),
      });
    } catch (error) {
      const cause =
        error instanceof Error && error.name === "TimeoutError"
          ? "no answer in time"
          : "no connection";
      throw new Failure(
        `Could not reach ${settings.url} (${cause}). Check "url" in ${CONFIG_FILE} or pass --url.`,
      );
    }
  }

  async function request(path: string, init: RequestInit, timeout = TIMEOUT_MS): Promise<Response> {
    let response = await send(path, init, timeout);
    for (let waits = 0; response.status === TOO_MANY_REQUESTS && waits < MOST_WAITS; waits++) {
      const seconds = Number(response.headers.get("retry-after") ?? "");
      if (!(seconds > 0 && seconds <= LONGEST_WAIT_SECONDS)) break;
      settings.onWait(seconds);
      await settings.sleep(seconds * 1000);
      response = await send(path, init, timeout);
    }
    if (response.ok) return response;
    const reason = reasonOf(await response.text());
    if (reason === null) throw notTessera(response.status);
    const advice = settings.credential === null ? {} : ADVICE[settings.credential.kind];
    throw new Failure(`${reason}${advice[response.status] ?? ""}`);
  }

  async function json(response: Response): Promise<unknown> {
    try {
      return await response.json();
    } catch {
      throw notTessera(response.status);
    }
  }

  const sendJson = async (
    method: "POST" | "PATCH",
    path: string,
    body: unknown,
    timeout = TIMEOUT_MS,
  ) =>
    json(
      await request(
        path,
        {
          method,
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
        timeout,
      ),
    );

  async function publicationAfter(path: string): Promise<ApiPublication> {
    const body = await json(await request(path, { method: "POST" }));
    if (!isRecord(body) || !Array.isArray(body.files)) throw notTessera(200);
    return body as ApiPublication;
  }

  return {
    async status() {
      const body = await json(
        await request(apiPath(settings.project, "status"), { method: "GET" }),
      );
      if (!isRecord(body) || !isRecord(body.project) || !Array.isArray(body.coverage)) {
        throw notTessera(200);
      }
      return body as ApiStatus;
    },
    async importFile(file, options) {
      const query = options.dryRun ? "?dryRun=1" : "";
      const response = await request(`${apiPath(settings.project, "import")}${query}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(file),
      });
      const body = await json(response);
      if (!isRecord(body) || typeof body.dryRun !== "boolean") throw notTessera(200);
      return body as ApiImport;
    },
    async exportLanguage(lang, options) {
      const query = queryOf(lang, options);
      query.set("format", options.format);
      const response = await request(`${apiPath(settings.project, "export")}?${query}`, {
        method: "GET",
      });
      return response.text();
    },
    async entries(lang, options) {
      const query = queryOf(lang, options);
      const body = await json(
        await request(`${apiPath(settings.project, "entries")}?${query}`, { method: "GET" }),
      );
      if (!isRecord(body) || !Array.isArray(body.entries)) throw notTessera(200);
      return (body as ApiEntries).entries;
    },
    async checks(lang, cursor) {
      const query = new URLSearchParams();
      if (lang !== undefined) query.set("lang", lang);
      if (cursor !== null) query.set("cursor", cursor);
      const response = await request(`${apiPath(settings.project, "checks")}?${query}`, {
        method: "GET",
      });
      const body = await json(response);
      if (!isRecord(body) || !Array.isArray(body.findings) || typeof body.checked !== "number") {
        throw notTessera(200);
      }
      return body as ApiChecks;
    },
    async proofread(asked) {
      const path = apiPath(settings.project, "checks/proofread");
      const body = await sendJson("POST", path, asked, READING_TIMEOUT_MS);
      if (!isRecord(body) || typeof body.read !== "number" || typeof body.left !== "number") {
        throw notTessera(200);
      }
      return body as ApiProofread;
    },
    async keyId(key, namespace) {
      const query = new URLSearchParams({ key, ...(namespace === undefined ? {} : { namespace }) });
      const body = await json(
        await request(`${apiPath(settings.project, "keys")}?${query}`, { method: "GET" }),
      );
      if (!isRecord(body) || !Array.isArray(body.keys)) throw notTessera(200);
      const [found] = (body as ApiKeys).keys;
      if (found === undefined) {
        const file = namespace === undefined ? "" : ` in ${namespace}`;
        throw new Failure(`There is no key ${key}${file} in this project.`);
      }
      return found.id;
    },
    async screenshots(keyId) {
      const path = apiPath(settings.project, `keys/${keyId}/screenshots`);
      const body = await json(await request(path, { method: "GET" }));
      if (!isRecord(body) || !Array.isArray(body.screenshots)) throw notTessera(200);
      return (body as ApiScreenshots).screenshots;
    },
    async addScreenshot(keyId, { name, bytes, type }) {
      const path = apiPath(settings.project, `keys/${keyId}/screenshots`);
      const response = await request(`${path}?${new URLSearchParams({ filename: name })}`, {
        method: "POST",
        headers: { "content-type": type },
        body: bytes,
      });
      const body = await json(response);
      if (!isRecord(body) || typeof body.id !== "string") throw notTessera(200);
      return body as ApiScreenshot;
    },
    async publications() {
      const path = apiPath(settings.project, "publications");
      const body = await json(await request(path, { method: "GET" }));
      if (!isRecord(body) || !Array.isArray(body.publications)) throw notTessera(200);
      return (body as ApiPublications).publications;
    },
    async publish(id) {
      return publicationAfter(apiPath(settings.project, `publications/${id}/publish`));
    },
    async versions(id) {
      const path = apiPath(settings.project, `publications/${id}/versions`);
      const body = await json(await request(path, { method: "GET" }));
      if (!isRecord(body) || !Array.isArray(body.versions)) throw notTessera(200);
      return (body as ApiVersions).versions;
    },
    async goBackTo(id, version) {
      return publicationAfter(
        apiPath(settings.project, `publications/${id}/versions/${version}/live`),
      );
    },
    async importMemory(file) {
      const response = await request(apiPath(settings.project, "memory"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(file),
      });
      const body = await json(response);
      if (!isRecord(body) || typeof body.saved !== "number" || !isRecord(body.skipped)) {
        throw notTessera(200);
      }
      return body as ApiMemoryImport;
    },
    async exportMemory(part) {
      const response = await request(`${apiPath(settings.project, "memory")}?part=${part}`, {
        method: "GET",
      });
      const parts = Number(response.headers.get(MEMORY_PARTS_HEADER));
      if (!Number.isInteger(parts) || parts < 1) throw notTessera(response.status);
      return { text: await response.text(), parts };
    },
    async comments({ lang, all, cursor }) {
      const query = new URLSearchParams({ state: all ? "all" : "open" });
      if (lang !== undefined) query.set("lang", lang);
      if (cursor !== null) query.set("cursor", cursor);
      const body = await json(
        await request(`${apiPath(settings.project, "comments")}?${query}`, { method: "GET" }),
      );
      if (!isRecord(body) || !Array.isArray(body.threads)) throw notTessera(200);
      return body as ApiComments;
    },
    async comment(said) {
      const body = await sendJson("POST", apiPath(settings.project, "comments"), said);
      if (!isRecord(body) || !isRecord(body.thread)) throw notTessera(200);
      return body as ApiThreadSaid;
    },
    async openThread(threadId, open) {
      const path = `${apiPath(settings.project, "comments")}/${encodeURIComponent(threadId)}`;
      const body = await sendJson("PATCH", path, { open });
      if (!isRecord(body) || !Array.isArray(body.comments)) throw notTessera(200);
      return body as ApiThread;
    },
    async inbox(unread) {
      const path = unread ? "/api/v1/inbox?unread=true" : "/api/v1/inbox";
      const body = await json(await request(path, { method: "GET" }));
      if (!isRecord(body) || !Array.isArray(body.notifications)) throw notTessera(200);
      return body as ApiInbox;
    },
    async markInboxRead(comments) {
      await sendJson("POST", "/api/v1/inbox/read", { comments });
    },
    async startLogin(name) {
      const body = await sendJson("POST", "/api/v1/login/start", { name });
      if (!isRecord(body) || typeof body.device !== "string" || typeof body.page !== "string") {
        throw notTessera(200);
      }
      return body as ApiLogin;
    },
    async collectLogin(device) {
      const body = await sendJson("POST", "/api/v1/login/collect", { device });
      if (!isRecord(body) || typeof body.status !== "string") throw notTessera(200);
      return body as ApiLoginState;
    },
    async endLogin() {
      const response = await send("/api/v1/login/end", { method: "POST" }, TIMEOUT_MS);
      if (!response.ok && response.status !== UNAUTHORIZED) throw notTessera(response.status);
    },
  };
}
