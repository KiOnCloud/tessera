import type { Db } from "../src/server/platform";

export type OlderTestDb = {
  run(statement: string): Promise<void>;
  migrate(): Promise<Db>;
};
