import { mediaKey } from "./storageUrl";
import { basicGate, privateStagingResponse } from "./stagingGate";

type ProductionEnv = Pick<CloudflareEnv, "APP_ENV" | "CUTOVER_STATE" | "BETTER_AUTH_URL" | "VERIFY_PASSWORD" | "DB">;
const canonicalOrigin = "https://matchalog.u5u5u5u.work";

function unavailable() {
  return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
}

// Sealing is terminal. Cold isolates and replacement bindings must read their own marker.
const sealed = new WeakSet<D1Database>();
async function isSealed(db: D1Database) {
  if (!db) return false;
  if (sealed.has(db)) return true;
  try {
    const row = await db.prepare(
      "SELECT 1 AS verified FROM matcha_production_migration WHERE id = 1 AND phase = 'sealed'",
    ).first<{ verified: number }>();
    if (row?.verified !== 1) return false;
    sealed.add(db);
    return true;
  } catch {
    return false;
  }
}

export async function allowScheduledWork(env: ProductionEnv) {
  if (env.APP_ENV === "development" || env.APP_ENV === "staging") return true;
  return env.APP_ENV === "production" && env.CUTOVER_STATE === "live" &&
    env.BETTER_AUTH_URL === canonicalOrigin && await isSealed(env.DB);
}

// The pre-release preview dispatches only known anonymous reads and their media.
function reviewPath(path: string) {
  if (["/", "/posts", "/search", "/login", "/signup", "/reset-password", "/reset-password/confirm",
       "/api/image-proxy", "/favicon.ico", "/apple-icon.png", "/manifest.webmanifest"].includes(path)) return true;
  if (/^\/(?:user|post)\/[A-Za-z0-9_-]+$/.test(path) && path !== "/post/new") return true;
  if (mediaKey(path)) return true;
  if (path.startsWith("/_next/static/")) {
    return /^\/_next\/static\/[A-Za-z0-9/_.%~()\[\]-]+$/.test(path) && !/%(?:2e|2f|5c)/i.test(path);
  }
  return /^\/[A-Za-z0-9_-]+\.(?:svg|png|ico)$/.test(path);
}

function cutoverHealth(request: Request, state: "verify" | "live") {
  if (new URL(request.url).pathname !== "/api/cutover-health") return;
  const headers = { "Cache-Control": "private, no-store", "Content-Type": "application/json", Vary: "Authorization" };
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { ...headers, Allow: "GET, HEAD" } });
  }
  const body = request.method === "HEAD" ? null : JSON.stringify({ environment: "production", state });
  return new Response(body, { headers });
}

export async function serveProduction(
  request: Request, env: ProductionEnv, serve: (request: Request) => Promise<Response>,
): Promise<Response> {
  if (env.BETTER_AUTH_URL !== canonicalOrigin) return unavailable();
  if (env.CUTOVER_STATE === "live") {
    if (new URL(request.url).origin !== canonicalOrigin) {
      return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
    }
    if (!await isSealed(env.DB)) return unavailable();
    return cutoverHealth(request, "live") ?? serve(request);
  }
  if (env.CUTOVER_STATE !== "verify") return unavailable();
  const challenge = await basicGate(request, "verify", env.VERIFY_PASSWORD, "Matcha Log verification");
  if (challenge) return challenge;
  const health = cutoverHealth(request, "verify");
  if (health) return health;
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD", "Cache-Control": "no-store" } });
  }
  const path = new URL(request.url).pathname;
  if (path === "/api/auth/get-session") {
    return Response.json(null, { headers: { "Cache-Control": "private, no-store", Vary: "Authorization" } });
  }
  if (!reviewPath(path) || request.headers.has("next-action")) {
    return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  const headers = new Headers();
  for (const name of ["accept", "accept-encoding", "accept-language", "if-none-match", "range", "user-agent"]) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  const response = privateStagingResponse(await serve(new Request(request, { headers })));
  response.headers.delete("set-cookie");
  return response;
}
