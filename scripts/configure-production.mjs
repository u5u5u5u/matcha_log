import { pathToFileURL } from "node:url";
import { accountClient, check, readLocalConfig, writeConfig } from "./worker-config.mjs";

const worker = "matcha-log-production";
const databaseId = "c680d197-55f7-4b60-a178-016f9498362b";
const bucket = "matcha-log-media-production";
const subdomain = "u5u5u5u";
const canonical = "https://matchalog.u5u5u5u.work";
const sender = "noreply@u5u5u5u.work";

// Production storage and the dedicated placeholder Worker are already provisioned.
// Look them up by their known identities rather than creating or adopting a new target.
export async function productionConfig(local, env, args = [], fetchApi = fetch) {
  check(args.length <= 1 && args.every(arg => arg === "--provision" || arg === "--publish"),
    "Usage: node scripts/configure-production.mjs [--provision | --publish]");
  const publish = args[0] === "--publish";
  const mode = env.MATCHA_PRODUCTION_ROUTE_MODE;
  check(mode === "dashboard" || (!publish && mode === undefined),
    "Set MATCHA_PRODUCTION_ROUTE_MODE=dashboard to publish with separate dashboard routing.");
  const account = env.MATCHA_PRODUCTION_ACCOUNT_ID || env.MATCHA_CF_ACCOUNT_ID;
  check(![env.MATCHA_CF_ACCOUNT_ID, env.CLOUDFLARE_ACCOUNT_ID].some(id => id && id !== account), "Cloudflare account IDs disagree.");
  check(!env.MATCHA_PRODUCTION_D1_ID || env.MATCHA_PRODUCTION_D1_ID === databaseId, "The production D1 UUID does not match its pin.");
  check(env.MATCHA_STAGING_D1_ID !== databaseId && local.d1_databases[0].database_id !== databaseId,
    "Refusing shared local/staging/production D1 identities.");
  check((env.MATCHA_PRODUCTION_ORIGIN ?? canonical) === canonical, "Production requires its established canonical HTTPS origin.");
  check((env.EMAIL_PROVIDER ?? "resend") === "resend" && (env.EMAIL_FROM ?? sender) === sender,
    "Use the verified production Resend sender.");

  const api = accountClient(account, env.CLOUDFLARE_API_TOKEN, fetchApi);
  const bucketPath = "/r2/buckets/" + bucket;
  const [workersDev, db, media, managed, custom, script] = await Promise.all([
    api("/workers/subdomain"), api("/d1/database/" + databaseId),
    api(bucketPath), api(bucketPath + "/domains/managed"), api(bucketPath + "/domains/custom"),
    api("/workers/scripts/" + worker + "/settings"),
  ]);
  check(workersDev.subdomain === subdomain && db.uuid === databaseId && db.name === worker, "Production account or D1 identity mismatch.");
  check(media.name === bucket && managed.enabled === false && Array.isArray(custom.domains) &&
    custom.domains.every(domain => domain.enabled === false), "Production R2 must be the dedicated private bucket.");
  const binding = (name, type) => script.bindings?.find(entry => entry.name === name && entry.type === type);
  check(binding("APP_ENV", "plain_text")?.text === "production" && binding("DB", "d1")?.id === databaseId &&
    binding("MEDIA", "r2_bucket")?.bucket_name === bucket, "Existing Worker does not match the dedicated production targets.");
  check(binding("CUTOVER_STATE", "plain_text")?.text === "verify",
    "Expected the production verify Worker. Do not redeploy an already-live Worker.");
  if (publish) {
    check(binding("BETTER_AUTH_URL", "plain_text")?.text === canonical &&
      ["VERIFY_PASSWORD", "BETTER_AUTH_SECRET", "RESEND_API_KEY"].every(key => binding(key, "secret_text")),
      "Deploy the protected verify Worker on its canonical origin and register its production secrets.");
    const query = await api("/d1/database/" + databaseId + "/query", {
      sql: "SELECT 1 AS sealed FROM matcha_production_migration WHERE id=1 AND phase='sealed'",
    });
    check(query.length === 1 && query[0].success === true && query[0].results?.[0]?.sealed === 1,
      "Seal the verified production snapshot before publishing.");
  }

  const config = {
    ...local, account_id: account, name: worker, workers_dev: true, preview_urls: false, routes: [],
    assets: { ...local.assets, run_worker_first: true },
    d1_databases: [{ ...local.d1_databases[0], database_name: worker, database_id: databaseId }],
    r2_buckets: [{ binding: "MEDIA", bucket_name: bucket }],
    services: [{ binding: "WORKER_SELF_REFERENCE", service: worker }],
    vars: { APP_ENV: "production", CUTOVER_STATE: publish ? "live" : "verify",
      BETTER_AUTH_URL: canonical, EMAIL_PROVIDER: "resend", EMAIL_FROM: sender },
    triggers: publish ? local.triggers : { crons: [] },
  };
  return { config, filename: publish ? "wrangler.production.live.json" : "wrangler.production.json",
    preview: "https://" + worker + "." + subdomain + ".workers.dev" };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { config, filename, preview } = await productionConfig(await readLocalConfig(), process.env, process.argv.slice(2));
  await writeConfig(filename, config);
  console.log("Created " + filename + " (" + config.vars.CUTOVER_STATE + ").");
  if (config.vars.CUTOVER_STATE === "verify") console.log("Verify Worker: " + preview);
  else console.log("Activate the canonical route and proxy separately in the dashboard.");
}
