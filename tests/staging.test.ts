import test from "node:test";
import assert from "node:assert/strict";
import { privateStagingResponse, stagingGate, stagingStaticAsset } from "../src/lib/stagingGate";

test("staging blocks requests before secrets are provisioned and challenges invalid access", async () => {
  const req = new Request("https://example.test/posts");
  assert.equal((await stagingGate(req, { APP_ENV: "staging" }))?.status, 503);
  const secret = "example12345";
  assert.equal((await stagingGate(req, { APP_ENV: "staging", STAGING_PASSWORD: secret.slice(1) }))?.status, 503);
  const env = { APP_ENV: "staging" as const, STAGING_PASSWORD: secret };
  assert.equal((await stagingGate(req, env))?.status, 401);
  assert.equal(await stagingGate(new Request(req, { headers: { authorization: "Basic " + btoa("staging:" + secret) } }), env), undefined);
});

test("authenticated staging responses keep cookies but cannot enter shared caches", () => {
  const upstream = new Response(null, { status: 304, headers: {
    "Cache-Control": "public, max-age=3600", Vary: "Accept-Encoding", "Set-Cookie": "sample=1; HttpOnly",
  } });
  const response = privateStagingResponse(upstream);
  assert.equal(response.status, 304);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.match(response.headers.get("Vary") || "", /Authorization/i);
  assert.match(response.headers.get("Vary") || "", /Accept-Encoding/i);
  assert.deepEqual(response.headers.getSetCookie(), ["sample=1; HttpOnly"]);
});

test("protected assets include the logo and built chunks while app routes fall through", async () => {
  const found = new Response("file");
  const assets = { fetch: async () => found };
  for (const path of ["/matcha_log_logo.svg", "/_next/static/chunks/main.js"]) {
    assert.equal(await stagingStaticAsset(new Request("https://example.test" + path), assets), found);
  }
  for (const path of ["/login", "/media/imported/example.png", "/api/auth/get-session"]) {
    assert.equal(await stagingStaticAsset(new Request("https://example.test" + path), assets), undefined);
  }
  assert.equal(await stagingStaticAsset(new Request("https://example.test/favicon.ico"), {
    fetch: async () => new Response(null, { status: 404 }),
  }), undefined);
});
