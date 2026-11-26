import { readFile, writeFile } from "node:fs/promises";

// Resource names are fixed so the checked-in development bindings cannot be reused.
const local = JSON.parse(await readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8"));
const { MATCHA_CF_ACCOUNT_ID: accountId, MATCHA_STAGING_D1_ID: databaseId,
  MATCHA_STAGING_ORIGIN: origin, MATCHA_STAGING_EMAIL: emailBinding } = process.env;
if (!/^[a-f\d]{32}$/i.test(accountId ?? "") ||
    !/^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(databaseId ?? "") ||
    databaseId === local.d1_databases[0].database_id || !origin ||
    !/^https:\/\/matcha-log-staging\.[a-z\d-]+\.workers\.dev$/.test(origin)) {
  throw new Error("Set MATCHA_CF_ACCOUNT_ID, MATCHA_STAGING_D1_ID and MATCHA_STAGING_ORIGIN for the isolated staging Worker.");
}
const stagingName = "matcha-log-staging";
const token = process.env.CLOUDFLARE_API_TOKEN;
if (!token) throw new Error("Set CLOUDFLARE_API_TOKEN to verify the staging resources.");
async function requireResource(path, expectedName) {
  const response = await fetch("https://api.cloudflare.com/client/v4/accounts/" + accountId + path,
    { headers: { Authorization: "Bearer " + token }, redirect: "error" });
  if (!response.ok) throw new Error("Staging resource lookup failed (" + response.status + ").");
  const payload = await response.json();
  if (!payload.success || payload.result?.name !== expectedName) {
    throw new Error("Staging resource identity mismatch.");
  }
}
await Promise.all([
  requireResource("/d1/database/" + databaseId, stagingName),
  requireResource("/r2/buckets/matcha-log-media-staging", "matcha-log-media-staging"),
]);
const config = {
  ...local, account_id: accountId, name: stagingName, workers_dev: true,
  assets: { ...local.assets, run_worker_first: true },
  services: [{ binding: "WORKER_SELF_REFERENCE", service: stagingName }],
  d1_databases: [{ ...local.d1_databases[0], database_name: stagingName, database_id: databaseId }],
  r2_buckets: [{ binding: "MEDIA", bucket_name: "matcha-log-media-staging" }],
  vars: { APP_ENV: "staging", BETTER_AUTH_URL: origin },
};
if (emailBinding === "1") config.send_email = [{ name: "EMAIL" }];
await writeFile(new URL("../wrangler.staging.json", import.meta.url), JSON.stringify(config, null, 2) + "\n", { mode: 0o600 });
console.log("Created wrangler.staging.json for the isolated staging Worker.");
