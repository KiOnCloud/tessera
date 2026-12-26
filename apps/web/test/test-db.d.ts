declare module "tessera:test-db" {
  export function createTestDb(): Promise<import("../src/server/platform").Db>;
}

declare namespace Cloudflare {
  interface Env {
    TEST_MIGRATIONS: import("cloudflare:test").D1Migration[];
  }
}
