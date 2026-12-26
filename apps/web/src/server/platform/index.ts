import type { BatchItem, BatchResponse } from "drizzle-orm/batch";
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import type * as schema from "../db/schema";

type BatchQueries = readonly [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]];

export type Db = BaseSQLiteDatabase<"async", unknown, typeof schema> & {
  batch<Queries extends BatchQueries>(queries: Queries): Promise<BatchResponse<Queries>>;
};

export type Env = {
  runtime: "workers" | "node";
};

export type Platform = {
  db: Db;
  env: Env;
  afterResponse(task: Promise<unknown>): void;
};

export { platform } from "tessera:platform-runtime";
