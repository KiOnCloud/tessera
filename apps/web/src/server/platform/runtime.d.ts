declare module "tessera:platform-runtime" {
  export const platform: import("./index").Platform;
}

declare namespace Cloudflare {
  interface Env {
    BETTER_AUTH_SECRET?: string;
  }
}
