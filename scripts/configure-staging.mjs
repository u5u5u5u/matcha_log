import { pathToFileURL } from "node:url";
import { email } from "zod";
import { accountClient, check, readLocalConfig, uuidPattern, writeConfig } from "./worker-config.mjs";

export async function stagingConfig(local, env, fetchApi = fetch) {
  const { MATCHA_CF_ACCOUNT_ID: account, MATCHA_STAGING_D1_ID: databaseId, MATCHA_STAGING_ORIGIN: origin } = env;
  const name = "matcha-log-staging";
  const resourceSet = env.MATCHA_STAGING_RESOURCES ?? "standard";
  check(resourceSet === "standard" || resourceSet === "workshop", "Unknown MATCHA_STAGING_RESOURCES.");
  const database = resourceSet === "workshop" ? "matcha-log-workshop-staging" : name;
  const bucket = resourceSet === "workshop" ? "matcha-log-workshop-media-staging" : "matcha-log-media-staging";
  check(uuidPattern.test(databaseId ?? "") && databaseId !== local.d1_databases[0].database_id &&
    /^https:\/\/matcha-log-staging\.[a-z\d-]+\.workers\.dev$/.test(origin ?? ""),
    "Set the dedicated MATCHA_STAGING_D1_ID and HTTPS MATCHA_STAGING_ORIGIN.");
  check(!env.CLOUDFLARE_ACCOUNT_ID || env.CLOUDFLARE_ACCOUNT_ID === account, "Cloudflare account IDs disagree.");
  const config = {
    ...local, account_id: account, name, workers_dev: true, preview_urls: false,
    assets: { ...local.assets, run_worker_first: true },
    services: [{ binding: "WORKER_SELF_REFERENCE", service: name }],
    d1_databases: [{ ...local.d1_databases[0], database_name: database, database_id: databaseId }],
    r2_buckets: [{ binding: "MEDIA", bucket_name: bucket }],
    vars: { APP_ENV: "staging", BETTER_AUTH_URL: origin },
  };
  if (env.MATCHA_STAGING_EMAIL === "1") {
    const provider = env.EMAIL_PROVIDER ?? "cloudflare";
    check(provider === "resend" || provider === "cloudflare", "Set EMAIL_PROVIDER to resend or cloudflare.");
    const sender = env.EMAIL_FROM?.trim();
    const recipient = env.RESET_EMAIL_ALLOWLIST?.trim();
    const mailbox = email();
    check(mailbox.safeParse(sender).success, "Set EMAIL_FROM to one sender address.");
    check(mailbox.safeParse(recipient).success, "Set RESET_EMAIL_ALLOWLIST to one recipient address.");
    config.vars.EMAIL_FROM = sender;
    config.vars.RESET_EMAIL_ALLOWLIST = recipient;
    if (provider === "resend") config.vars.EMAIL_PROVIDER = "resend";
    else config.send_email = [{ name: "EMAIL", destination_address: recipient, allowed_sender_addresses: [sender] }];
  }
  const api = accountClient(account, env.CLOUDFLARE_API_TOKEN, fetchApi);
  const verifyBindings = env.MATCHA_STAGING_VERIFY_BINDINGS === "1";
  const storagePath = verifyBindings ? "/workers/scripts/" + name + "/settings" : "/r2/buckets/" + bucket;
  const [db, workersDev, storage] = await Promise.all([
    api("/d1/database/" + databaseId),
    api("/workers/subdomain"),
    api(storagePath),
  ]);
  const storageMatches = verifyBindings
    ? Array.isArray(storage.bindings) &&
      storage.bindings.some(binding => binding.name === "DB" && binding.type === "d1" &&
        (binding.database_id ?? binding.id) === databaseId) &&
      storage.bindings.some(binding => binding.name === "MEDIA" && binding.type === "r2_bucket" && binding.bucket_name === bucket)
    : storage.name === bucket;
  check(db.name === database && db.uuid === databaseId && storageMatches &&
    origin === "https://" + name + "." + workersDev.subdomain + ".workers.dev", "Staging resource identity mismatch.");
  return config;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await writeConfig("wrangler.staging.json", await stagingConfig(await readLocalConfig(), process.env));
  console.log("Created wrangler.staging.json for the isolated staging Worker.");
}
