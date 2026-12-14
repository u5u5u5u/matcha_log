/// <reference types="@cloudflare/workers-types" />

interface CloudflareEnv {
  DB: D1Database;
  MEDIA: R2Bucket;
  ASSETS: Fetcher;
  WORKER_SELF_REFERENCE: Fetcher;
  APP_ENV: "development" | "staging" | "production";
  BETTER_AUTH_URL: string;
  BETTER_AUTH_SECRET: string;
  GEOAPIFY_API_KEY?: string;
  EMAIL_PROVIDER?: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  EMAIL?: { send(message: { from: string; to: string; subject: string; text: string }): Promise<unknown> };
  RESET_EMAIL_ALLOWLIST?: string;
  STAGING_PASSWORD?: string;
  CUTOVER_STATE?: "verify" | "live";
  VERIFY_PASSWORD?: string;
}

declare module "*/.open-next/worker.js" {
  const worker: { fetch(request: Request, env: CloudflareEnv, ctx: ExecutionContext): Promise<Response> };
  export default worker;
}
