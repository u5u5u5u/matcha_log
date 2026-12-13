import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { getPlatformProxy } from "wrangler";
import { allowScheduledWork, serveProduction } from "../src/lib/productionGate";

test("production requires a sealed D1 for live requests and cron, and protects read-only verification", async t => {
  const dir = await mkdtemp(join(tmpdir(), "matcha-gate-"));
  t.after(() => rm(dir, { force: true, recursive: true }));
  const configPath = join(dir, "wrangler.json");
  await writeFile(configPath, JSON.stringify({
    name: "matcha-release-gate-test", compatibility_date: "2025-11-01",
    d1_databases: [{ binding: "DB", database_name: "cutover", database_id: crypto.randomUUID() }],
  }));
  const runtime = await getPlatformProxy<{ DB: D1Database }>({ configPath, persist: false });
  t.after(() => runtime.dispose());
  const env = {
    APP_ENV: "production" as const, CUTOVER_STATE: "live" as const,
    BETTER_AUTH_URL: "https://matchalog.u5u5u5u.work", VERIFY_PASSWORD: crypto.randomUUID(),
    DB: runtime.env.DB,
  };
  const url = env.BETTER_AUTH_URL + "/posts";
  const serve = async () => new Response("app");
  const req = new Request(url);
  const health = new Request(env.BETTER_AUTH_URL + "/api/cutover-health");
  assert.equal((await serveProduction(req, { ...env, CUTOVER_STATE: undefined }, serve)).status, 503);
  assert.equal((await serveProduction(health, env, serve)).status, 503);
  assert.equal(await allowScheduledWork(env), false);
  await env.DB.prepare("CREATE TABLE matcha_production_migration(id INTEGER PRIMARY KEY, phase TEXT)").run();
  await env.DB.prepare("INSERT INTO matcha_production_migration VALUES (1, 'copying')").run();
  assert.equal((await serveProduction(req, env, serve)).status, 503);
  await env.DB.prepare("UPDATE matcha_production_migration SET phase = 'sealed' WHERE id = 1").run();
  assert.equal(await allowScheduledWork(env), true);
  assert.equal(await (await serveProduction(req, env, serve)).text(), "app");
  const liveHealth = await serveProduction(health, env, serve);
  assert.equal(liveHealth.status, 200);
  assert.equal(liveHealth.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await liveHealth.json(), { environment: "production", state: "live" });
  assert.equal((await serveProduction(new Request(health, { method: "POST" }), env, serve)).status, 405);
  assert.equal((await serveProduction(new Request("https://preview.example/api/cutover-health"), env, serve)).status, 404);
  for (const origin of ["", "http://matchalog.u5u5u5u.work", url, "https://different.example"]) {
    assert.equal((await serveProduction(req, { ...env, BETTER_AUTH_URL: origin }, serve)).status, 503);
    assert.equal(await allowScheduledWork({ ...env, BETTER_AUTH_URL: origin }), false);
  }
  const reviewEnv = { ...env, CUTOVER_STATE: "verify" as const };
  assert.equal(await allowScheduledWork(reviewEnv), false);
  assert.equal(await allowScheduledWork({ ...env, APP_ENV: "staging" }), true);
  assert.equal((await serveProduction(req, reviewEnv, serve)).status, 401);
  assert.equal((await serveProduction(health, reviewEnv, serve)).status, 401);
  assert.equal((await serveProduction(req, { ...reviewEnv, VERIFY_PASSWORD: undefined }, serve)).status, 503);

  const reviewHeaders = { authorization: "Basic " + btoa("verify:" + env.VERIFY_PASSWORD),
    cookie: "example=private", "x-middleware-rewrite": "example" };
  async function verify(path: string, method = "GET", extra: Record<string, string> = {}) {
    return serveProduction(new Request("https://preview.example" + path,
      { headers: { ...reviewHeaders, ...extra }, method }), reviewEnv, async upstream => {
      assert.equal(upstream.headers.get("authorization"), null);
      assert.equal(upstream.headers.get("cookie"), null);
      assert.equal(upstream.headers.get("x-middleware-rewrite"), null);
      return new Response("public preview", { headers: { "set-cookie": "sample=1" } });
    });
  }
  assert.deepEqual(await (await verify("/api/cutover-health")).json(), { environment: "production", state: "verify" });
  assert.equal(await (await verify("/api/cutover-health", "HEAD")).text(), "");
  assert.equal((await verify("/api/auth/request-password-reset", "POST")).status, 405);
  assert.equal((await verify("/posts", "POST")).status, 405);
  assert.equal((await verify("/posts", "GET", { "next-action": "test" })).status, 404);
  assert.equal((await verify("/api/auth/sign-out")).status, 404);
  assert.equal(await (await verify("/api/auth/get-session")).json(), null);
  assert.equal((await verify("/me")).status, 404);
  assert.equal((await verify("/favicon.ico", "HEAD")).status, 200);
  const preview = await verify("/search");
  assert.equal(preview.headers.get("set-cookie"), null);
  assert.equal(preview.headers.get("cache-control"), "private, no-store");
  assert.equal(await preview.text(), "public preview");
});
