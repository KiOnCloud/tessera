import {
  type ApiChecks,
  type ApiImport,
  type ApiImportRequest,
  type ApiMemoryImport,
  type ApiMemoryImportRequest,
  type ApiStatus,
  apiPath,
  MEMORY_PARTS_HEADER,
} from "@tessera/core/api";
import { CONFIG_FILE, KEY_VARIABLE } from "./config";
import { Failure } from "./context";

export type ClientSettings = {
  url: string;
  project: string;
  apiKey: string;
  fetch: typeof fetch;
};

export type Client = {
  status(): Promise<ApiStatus>;
  importFile(file: ApiImportRequest, options: { dryRun: boolean }): Promise<ApiImport>;
  exportLanguage(lang: string, options: { approvedOnly: boolean }): Promise<string>;
  checks(lang: string | undefined, cursor: string | null): Promise<ApiChecks>;
  importMemory(file: ApiMemoryImportRequest): Promise<ApiMemoryImport>;
  exportMemory(part: number): Promise<{ text: string; parts: number }>;
};

const TIMEOUT_MS = 60_000;

const advice: Record<number, string> = {
  401: ` Create a key in the project's Settings and set ${KEY_VARIABLE} to it.`,
  403: ` Check "project" in ${CONFIG_FILE}: a key works for the one project it was created in.`,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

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

  async function request(path: string, init: RequestInit): Promise<Response> {
    let response: Response;
    try {
      response = await settings.fetch(`${settings.url}${path}`, {
        ...init,
        headers: { ...init.headers, authorization: `Bearer ${settings.apiKey}` },
        signal: AbortSignal.timeout(TIMEOUT_MS),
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
    if (response.ok) return response;
    const reason = reasonOf(await response.text());
    if (reason === null) throw notTessera(response.status);
    throw new Failure(`${reason}${advice[response.status] ?? ""}`);
  }

  async function json(response: Response): Promise<unknown> {
    try {
      return await response.json();
    } catch {
      throw notTessera(response.status);
    }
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
      const query = new URLSearchParams({ lang });
      if (options.approvedOnly) query.set("approvedOnly", "1");
      const response = await request(`${apiPath(settings.project, "export")}?${query}`, {
        method: "GET",
      });
      return response.text();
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
  };
}
