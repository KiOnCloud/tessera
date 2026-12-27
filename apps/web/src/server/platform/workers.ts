import { env as bindings, waitUntil } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "../db/schema";
import type { Platform } from "./index";

export const platform: Platform = {
  db: drizzle(bindings.DB, { schema }),
  env: { runtime: "workers" },
  afterResponse: (task) => waitUntil(task),
};
