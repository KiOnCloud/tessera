declare module "tessera:test-db" {
  export function createTestDb(): Promise<import("../src/server/platform").Db>;
  export function createTestStorage(): Promise<
    import("../src/server/platform/storage").FileStorage
  >;
  export function createTestDbBefore(
    migration: string,
  ): Promise<import("./older-test-db").OlderTestDb>;
}

declare namespace Cloudflare {
  interface Env {
    TEST_MIGRATIONS: import("cloudflare:test").D1Migration[];
  }
}
