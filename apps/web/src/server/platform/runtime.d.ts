declare module "tessera:platform-runtime" {
  export const platform: import("./index").Platform;
}

declare namespace Cloudflare {
  interface Env {
    BETTER_AUTH_SECRET?: string;
    ANTHROPIC_API_KEY?: string;
    ANTHROPIC_BASE_URL?: string;
    GUIDE_MAIL_FROM?: string;
    SUMMARY_TO?: string;
    SITE_LINKS?: string;
    STATUS_URL?: string;
    BILLING_PLANS?: string;
    BILLING_CREDIT_PACKS?: string;
    POLAR_ACCESS_TOKEN?: string;
    POLAR_WEBHOOK_SECRET?: string;
    POLAR_API_URL?: string;
    AI_SECOND_MODELS?: string;
    OPENAI_API_KEY?: string;
    OPENAI_BASE_URL?: string;
    GEMINI_API_KEY?: string;
    GEMINI_BASE_URL?: string;
    GOOGLE_CLIENT_ID?: string;
    GOOGLE_CLIENT_SECRET?: string;
    GITHUB_CLIENT_ID?: string;
    GITHUB_CLIENT_SECRET?: string;
    WEBHOOK_PRIVATE_HOSTS?: string;
  }
}
