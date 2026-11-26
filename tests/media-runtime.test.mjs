import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
const require = createRequire(import.meta.url);
const { collectMedia, sweepMedia } = require("../src/lib/mediaGc.ts");
const { importedMediaUrl, readMedia, storeMedia } = require("../src/lib/mediaStore.ts");


test("D1 + R2 local bindings serve attached bytes and collect detached and abandoned uploads", async (t) => {
  const { getPlatformProxy, unstable_splitSqlQuery } = require("wrangler");
  const dir = await mkdtemp(join(tmpdir(), "matcha-media-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const configPath = join(dir, "wrangler.json");
  await writeFile(configPath, JSON.stringify({
    name: "matcha-media-test", compatibility_date: "2025-09-01",
    d1_databases: [{ binding: "DB", database_name: "local-test", database_id: "00000000-0000-4000-8000-000000000003" }],
    r2_buckets: [{ binding: "MEDIA", bucket_name: "local-test-images" }],
  }));
  const { env, dispose } = await getPlatformProxy({ configPath, persist: false });
  t.after(dispose);
  for (const file of ["0001_domain.sql", "0002_auth.sql", "0003_media.sql"]) {
    const sql = await readFile(new URL("../migrations/" + file, import.meta.url), "utf8");
    await env.DB.batch(unstable_splitSqlQuery(sql).map((statement) => env.DB.prepare(statement)));
  }
  await env.DB.prepare("INSERT INTO users(id,email) VALUES ('u1','test@example.test')").run();
  const bytes = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+dVxkAAAAASUVORK5CYII=", "base64"));
  const file = new File([bytes], "ignored.png", { type: "image/png" });
  const { url } = await storeMedia(env, "u1", "icon", file);
  assert.ok(url);
  const key = url.slice("/media/".length);
  const request = new Request("https://test.invalid" + url);
  assert.equal((await readMedia(env, request, url)).status, 404);
  await env.DB.prepare("UPDATE users SET icon_url=? WHERE id='u1'").bind(url).run();
  const image = await readMedia(env, request, url);
  assert.equal(image.status, 200);
  assert.equal(image.headers.get("content-type"), "image/png");
  assert.deepEqual(new Uint8Array(await image.arrayBuffer()), bytes);
  const conditional = new Request(request, { headers: { "if-none-match": image.headers.get("etag") } });
  assert.equal((await readMedia(env, conditional, url)).status, 304);
  const head = await readMedia(env, new Request(request, { method: "HEAD" }), url);
  assert.equal(head.headers.get("content-length"), String(bytes.length));
  assert.equal(head.body, null);
  await collectMedia(env, url, Math.floor(Date.now() / 1000));
  assert.ok(await env.MEDIA.head(key));
  await env.DB.prepare("UPDATE users SET icon_url=NULL WHERE id='u1'").run();
  await collectMedia(env, url, 0);
  assert.equal(await env.MEDIA.head(key), null);
  assert.equal((await readMedia(env, request, url)).status, 404);

  const original = "https://example.test/storage/v1/object/public/bucket/old%20photo.png";
  const migrated = "/media/imported/" + createHash("sha256").update(original).digest("hex") + ".png";
  await env.DB.prepare("UPDATE users SET icon_url=? WHERE id='u1'").bind(migrated).run();
  assert.equal(await importedMediaUrl(env.DB, original), migrated);
  assert.equal(await importedMediaUrl(env.DB, "https://unregistered.example/test.png"), null);

  const { url: abandoned } = await storeMedia(env, "u1", "post", file);
  await env.DB.prepare("UPDATE media_objects SET touched_at=0 WHERE url=?").bind(abandoned).run();
  await sweepMedia(env);
  assert.equal(await env.MEDIA.head(abandoned.slice("/media/".length)), null);
});
