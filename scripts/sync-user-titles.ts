import { asc, gt } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { getPlatformProxy } from "wrangler";
import * as schema from "../src/lib/db/schema";
import { awardUserTitles } from "../src/lib/titleUtils";

// Use the same local D1 state as wrangler dev; this maintenance job has no remote mode.
async function syncTitles() {
  const proxy = await getPlatformProxy<CloudflareEnv>({ configPath: "wrangler.jsonc" });
  try {
    const db = drizzle(proxy.env.DB, { schema });
    let after: string | undefined;
    let processed = 0;
    for (;;) {
      const page = await db.select({ id: schema.users.id }).from(schema.users)
        .where(after === undefined ? undefined : gt(schema.users.id, after))
        .orderBy(asc(schema.users.id)).limit(50);
      if (!page.length) break;
      for (const user of page) await awardUserTitles(db, user.id);
      processed += page.length;
      after = page[page.length - 1].id;
    }
    console.log(`Checked title grants for ${processed} local profiles.`);
  } finally {
    await proxy.dispose();
  }
}

syncTitles().catch(() => {
  console.error("Local title sync failed. Apply the D1 migrations first.");
  process.exitCode = 1;
});
