import type { BatchItem, BatchResponse } from "drizzle-orm/batch";
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import type * as schema from "../db/schema";
import type { ReadOutbound, SendOutbound } from "../outbound";
import type { Settings } from "./settings";
import type { FileStorage } from "./storage";

type BatchQueries = readonly [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]];

export type Db = BaseSQLiteDatabase<"async", unknown, typeof schema> & {
  batch<Queries extends BatchQueries>(queries: Queries): Promise<BatchResponse<Queries>>;
};

export type Env = Settings & {
  runtime: "workers" | "node";
};

export type Mail = {
  to: string;
  subject: string;
  text: string;
  html: string;
  from?: string | undefined;
  headers?: Record<string, string>;
};

export type Mailer = {
  send(mail: Mail): Promise<void>;
};

export type SharedCache = {
  match(url: string): Promise<Response | undefined>;
  put(url: string, response: Response): Promise<void>;
};

export type Platform = {
  db: Db;
  env: Env;
  mailer: Mailer | null;
  storage: FileStorage;
  sendOutbound: SendOutbound;
  readOutbound: ReadOutbound;
  sharedCache: SharedCache | null;
  allowsRead(network: string): Promise<boolean>;
  afterResponse(task: Promise<unknown>): void;
  everyMinute(task: () => Promise<void>): void;
};

export { platform } from "tessera:platform-runtime";
