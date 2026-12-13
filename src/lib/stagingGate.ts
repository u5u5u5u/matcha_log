type GateEnvironment = Pick<CloudflareEnv, "APP_ENV" | "STAGING_PASSWORD">;

export async function stagingGate(request: Request, env: GateEnvironment) {
  if (env.APP_ENV === "development" || env.APP_ENV === "production") return;
  if (env.APP_ENV !== "staging") return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  return basicGate(request, "staging", env.STAGING_PASSWORD, "Matcha Log staging", 12);
}

export async function basicGate(
  request: Request,
  username: string,
  password: string | undefined,
  realm: string,
  minimumPasswordLength = 32,
) {
  if (!password || password.length < minimumPasswordLength) {
    return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  let expected: string;
  try {
    expected = "Basic " + btoa(username + ":" + password);
  } catch {
    return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  const encoder = new TextEncoder();
  const [left, right] = await Promise.all([expected, request.headers.get("authorization") || ""]
    .map(value => crypto.subtle.digest("SHA-256", encoder.encode(value))));
  const actual = new Uint8Array(right);
  let difference = 0;
  for (const [index, byte] of new Uint8Array(left).entries()) difference |= byte ^ actual[index];
  if (difference !== 0) {
    return new Response(null, { status: 401, headers: {
      "WWW-Authenticate": `Basic realm="${realm}", charset="UTF-8"`,
      "Cache-Control": "no-store",
    } });
  }
}

export function privateStagingResponse(response: Response) {
  const privateResponse = new Response(response.body, response);
  privateResponse.headers.set("Cache-Control", "private, no-store");
  privateResponse.headers.append("Vary", "Authorization");
  return privateResponse;
}

/** With run_worker_first, the entry point must explicitly consult ASSETS. */
export async function stagingStaticAsset(request: Request, assets: Pick<Fetcher, "fetch">) {
  const path = new URL(request.url).pathname;
  if (request.method !== "GET" && request.method !== "HEAD") return;
  if (!path.startsWith("/_next/static/") && !/^\/[^/]+\.[a-z0-9]+$/i.test(path)) return;
  const asset = await assets.fetch(request);
  if (asset.status !== 404) return asset;
}
