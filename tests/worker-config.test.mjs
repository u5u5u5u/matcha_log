import assert from "node:assert/strict";
import { test } from "node:test";
import { readLocalConfig } from "../scripts/worker-config.mjs";
import { productionConfig } from "../scripts/configure-production.mjs";
import { stagingConfig } from "../scripts/configure-staging.mjs";

const local = await readLocalConfig();
const account = "a".repeat(32);
const token = "fixture-deploy-token";
const canonical = "https://matchalog.u5u5u5u.work";
const productionDatabase = "c680d197-55f7-4b60-a178-016f9498362b";
const stagingDatabase = "980493b8-5330-49c9-91fe-af4caceafabb";
const prodEnv = { MATCHA_PRODUCTION_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token, MATCHA_PRODUCTION_ROUTE_MODE: "dashboard" };
const stagedEnv = { MATCHA_CF_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token, MATCHA_STAGING_D1_ID: stagingDatabase,
  MATCHA_STAGING_ORIGIN: "https://matcha-log-staging.u5u5u5u.workers.dev" };
const mail = { MATCHA_STAGING_EMAIL: "1", EMAIL_FROM: "matcha-staging@u5u5u5u.work", RESET_EMAIL_ALLOWLIST: "tester@example.org" };

function cloudflare(state = {}) {
  const calls = [];
  const prod = "matcha-log-production";
  const prodBucket = "matcha-log-media-production";
  const staging = state.workshop ? "matcha-log-workshop-staging" : "matcha-log-staging";
  const stageBucket = state.workshop ? "matcha-log-workshop-media-staging" : "matcha-log-media-staging";
  const settings = [
    { name: "DB", type: "d1", id: productionDatabase }, { name: "MEDIA", type: "r2_bucket", bucket_name: prodBucket },
    { name: "APP_ENV", type: "plain_text", text: "production" }, { name: "CUTOVER_STATE", type: "plain_text", text: "verify" },
    { name: "BETTER_AUTH_URL", type: "plain_text", text: canonical },
    ...["BETTER_AUTH_SECRET", "RESEND_API_KEY", "VERIFY_PASSWORD"].map(name => ({ name, type: "secret_text" })),
  ];
  const fetchApi = async (input, options) => {
    const url = new URL(input);
    assert.equal(url.origin, "https://api.cloudflare.com");
    assert.equal(options.headers.Authorization, "Bearer " + token);
    assert.equal(options.redirect, "error");
    const prefix = "/client/v4/accounts/" + account;
    assert.ok(url.pathname.startsWith(prefix + "/"));
    const path = url.pathname.slice(prefix.length);
    calls.push(path);
    const ok = result => Response.json({ success: true, result });
    if (options.method === "POST") {
      assert.equal(path, "/d1/database/" + productionDatabase + "/query");
      assert.deepEqual(JSON.parse(options.body), { sql: "SELECT 1 AS sealed FROM matcha_production_migration WHERE id=1 AND phase='sealed'" });
      return ok([{ success: true, results: state.unsealed ? [] : [{ sealed: 1 }] }]);
    }
    assert.equal(options.method, "GET");
    if (path === "/workers/subdomain") return ok({ subdomain: state.subdomain ?? "u5u5u5u" });
    if (path === "/d1/database/" + productionDatabase) return ok({ name: state.prodName ?? prod, uuid: productionDatabase });
    if (path === "/d1/database/" + stagingDatabase) return ok({ name: staging, uuid: stagingDatabase });
    if (path === "/r2/buckets/" + prodBucket) return ok({ name: state.bucket ?? prodBucket });
    if (path === "/r2/buckets/" + stageBucket) return ok({ name: stageBucket });
    if (path === "/workers/scripts/matcha-log-staging/settings") {
      return ok({ bindings: [
        { name: "DB", type: "d1", database_id: state.boundDatabase ?? stagingDatabase },
        { name: "MEDIA", type: "r2_bucket", bucket_name: state.boundBucket ?? stageBucket },
      ] });
    }
    if (path.endsWith("/domains/managed")) return ok({ enabled: state.public ?? false });
    if (path.endsWith("/domains/custom")) return ok({ domains: state.domains ?? [] });
    if (path === "/workers/scripts/" + prod + "/settings") {
      if (state.absent) return Response.json({ success: false }, { status: 404 });
      const bindings = settings.filter(item => item.name !== state.missing)
        .map(item => item.name === state.change?.name ? { ...item, ...state.change } : item);
      return ok({ bindings });
    }
    throw new Error("Unexpected endpoint " + path);
  };
  return { fetchApi, calls };
}

test("production preparation verifies the existing dedicated resources without any remote writes", async () => {
  const { fetchApi, calls } = cloudflare();
  const result = await productionConfig(local, prodEnv, ["--provision"], fetchApi);
  assert.equal(result.preview, "https://matcha-log-production.u5u5u5u.workers.dev");
  assert.equal(result.filename, "wrangler.production.json");
  assert.equal(result.config.vars.CUTOVER_STATE, "verify");
  assert.equal(result.config.vars.BETTER_AUTH_URL, canonical);
  assert.equal(result.config.assets.run_worker_first, true);
  assert.equal(result.config.workers_dev, true);
  assert.equal(result.config.preview_urls, false);
  assert.equal(result.config.r2_buckets[0].bucket_name, "matcha-log-media-production");
  assert.deepEqual(result.config.routes, []);
  assert.deepEqual(result.config.triggers.crons, []);
  assert.ok(calls.every(path => !path.endsWith("/query")));
});

test("dashboard publishing checks sealing with a read-only query and never requests a zone API", async () => {
  const { fetchApi, calls } = cloudflare();
  const result = await productionConfig(local, { ...prodEnv, MATCHA_PRODUCTION_D1_ID: productionDatabase,
    RESEND_API_KEY: "fixture-secret" }, ["--publish"], fetchApi);
  assert.equal(result.filename, "wrangler.production.live.json");
  assert.deepEqual(result.config.d1_databases[0].database_id, productionDatabase);
  assert.deepEqual(result.config.triggers, local.triggers);
  assert.deepEqual(result.config.routes, []);
  assert.equal(result.config.workers_dev, true);
  assert.equal(result.config.preview_urls, false);
  assert.equal(result.config.vars.CUTOVER_STATE, "live");
  assert.equal(result.config.vars.BETTER_AUTH_URL, canonical);
  assert.equal(result.config.vars.EMAIL_PROVIDER, "resend");
  assert.equal(result.config.vars.EMAIL_FROM, "noreply@u5u5u5u.work");
  assert.ok(!JSON.stringify(result).includes("fixture"));
  assert.equal(calls.filter(path => path.endsWith("/query")).length, 1);
});

test("publication refuses changed identities, unknown route modes, public storage and an unready Worker", async () => {
  for (const [state, vars, pattern] of [
    [{}, { MATCHA_PRODUCTION_ROUTE_MODE: undefined }, /ROUTE_MODE/],
    [{}, { MATCHA_PRODUCTION_ROUTE_MODE: "api" }, /ROUTE_MODE/],
    [{}, { MATCHA_PRODUCTION_ORIGIN: "https://matcha-log-production.u5u5u5u.workers.dev" }, /canonical/],
    [{}, { MATCHA_PRODUCTION_D1_ID: stagingDatabase }, /pin/],
    [{}, { MATCHA_STAGING_D1_ID: productionDatabase }, /shared/],
    [{}, { CLOUDFLARE_ACCOUNT_ID: "b".repeat(32) }, /disagree/],
    [{}, { EMAIL_FROM: "onboarding@resend.dev" }, /sender/],
    [{ absent: true }, {}, /404/],
    [{ subdomain: "unrelated" }, {}, /identity/],
    [{ prodName: "matcha-log-staging" }, {}, /identity/],
    [{ bucket: "unrelated" }, {}, /private bucket/],
    [{ public: true }, {}, /private bucket/],
    [{ domains: [{ enabled: true }] }, {}, /private bucket/],
    [{ change: { name: "DB", id: stagingDatabase } }, {}, /targets/],
    [{ change: { name: "MEDIA", bucket_name: "other" } }, {}, /targets/],
    [{ change: { name: "APP_ENV", text: "staging" } }, {}, /targets/],
    [{ change: { name: "CUTOVER_STATE", text: "live" } }, {}, /already-live/],
    [{ change: { name: "BETTER_AUTH_URL", text: "https://example.org" } }, {}, /canonical/],
    [{ missing: "RESEND_API_KEY" }, {}, /secrets/],
    [{ missing: "VERIFY_PASSWORD" }, {}, /secrets/],
    [{ unsealed: true }, {}, /Seal/],
  ]) {
    await assert.rejects(productionConfig(local, { ...prodEnv, ...vars }, ["--publish"], cloudflare(state).fetchApi), pattern);
  }
});

test("staging keeps the designated sender and recipient in both delivery modes and excludes secrets", async () => {
  for (const provider of ["resend", undefined, "cloudflare"]) {
    const config = await stagingConfig(local, { ...stagedEnv, ...mail, EMAIL_PROVIDER: provider,
      RESEND_API_KEY: "fixture-secret" }, cloudflare().fetchApi);
    assert.equal(config.vars.EMAIL_FROM, mail.EMAIL_FROM);
    assert.equal(config.vars.RESET_EMAIL_ALLOWLIST, mail.RESET_EMAIL_ALLOWLIST);
    assert.equal(config.vars.APP_ENV, "staging");
    if (provider === "resend") {
      assert.equal(config.vars.EMAIL_PROVIDER, "resend");
      assert.equal(config.send_email, undefined);
    } else {
      assert.equal(config.vars.EMAIL_PROVIDER, undefined);
      assert.deepEqual(config.send_email, [{ name: "EMAIL", destination_address: mail.RESET_EMAIL_ALLOWLIST,
        allowed_sender_addresses: [mail.EMAIL_FROM] }]);
    }
    assert.ok(!JSON.stringify(config).includes("fixture"));
  }
  const off = await stagingConfig(local, { ...stagedEnv, EMAIL_PROVIDER: "resend", EMAIL_FROM: mail.EMAIL_FROM }, cloudflare().fetchApi);
  assert.deepEqual(off.vars, { APP_ENV: "staging", BETTER_AUTH_URL: stagedEnv.MATCHA_STAGING_ORIGIN });
  assert.equal(off.send_email, undefined);
});

test("staging refuses multi-recipient/header injection and unrelated resources", async () => {
  for (const [vars, message] of [
    [{ EMAIL_PROVIDER: "unsupported" }, /EMAIL_PROVIDER/],
    [{ EMAIL_FROM: "foo@x.com\nCc:nobody@x.com" }, /EMAIL_FROM/],
    [{ RESET_EMAIL_ALLOWLIST: "x@example.org,y@example.org" }, /RESET_EMAIL_ALLOWLIST/],
    [{ RESET_EMAIL_ALLOWLIST: "" }, /RESET_EMAIL_ALLOWLIST/],
    [{ MATCHA_STAGING_D1_ID: productionDatabase }, /identity/],
    [{ MATCHA_STAGING_ORIGIN: "https://matcha-log-staging.unrelated.workers.dev" }, /identity/],
  ]) {
    await assert.rejects(stagingConfig(local, { ...stagedEnv, ...mail, ...vars }, cloudflare().fetchApi), message);
  }
});

test("staging CI is pinned to workshop storage when that resource set is selected", async () => {
  const env = { ...stagedEnv, MATCHA_STAGING_RESOURCES: "workshop", MATCHA_STAGING_VERIFY_BINDINGS: "1" };
  const { fetchApi, calls } = cloudflare({ workshop: true });
  const config = await stagingConfig(local, env, fetchApi);
  assert.equal(config.name, "matcha-log-staging");
  assert.equal(config.d1_databases[0].database_name, "matcha-log-workshop-staging");
  assert.equal(config.r2_buckets[0].bucket_name, "matcha-log-workshop-media-staging");
  assert.equal(config.routes, undefined);
  assert.ok(calls.includes("/workers/scripts/matcha-log-staging/settings"));
  assert.ok(calls.every(path => !path.startsWith("/r2/")));
  await assert.rejects(stagingConfig(local, env, cloudflare().fetchApi));
  for (const change of [{ boundDatabase: productionDatabase }, { boundBucket: "matcha-log-media-production" }]) {
    await assert.rejects(stagingConfig(local, env, cloudflare({ workshop: true, ...change }).fetchApi), /identity/);
  }
  await assert.rejects(stagingConfig(local, { ...env, MATCHA_STAGING_RESOURCES: "production" }, cloudflare().fetchApi),
    /Unknown MATCHA_STAGING_RESOURCES/);
});
