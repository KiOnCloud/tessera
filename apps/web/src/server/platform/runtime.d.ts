declare module "tessera:platform-runtime" {
  export const platform: import("./index").Platform;
}

declare namespace Cloudflare {
  interface Env {
    BETTER_AUTH_SECRET?: string;
    ANTHROPIC_API_KEY?: string;
    ANTHROPIC_BASE_URL?: string;
  }
}
