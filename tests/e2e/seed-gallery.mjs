import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { getPlatformProxy } from "wrangler";

// Run once before the preview starts, against the same disposable D1 and R2.
const { env, dispose } = await getPlatformProxy({
  configPath: resolve("wrangler.jsonc"),
  persist: { path: resolve("storage/v3") },
  remoteBindings: false,
});
try {
  const urls = [];
  for (let red = 1; red <= 5; red++) {
    const image = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
    image[13] = red; // First entry in the 1×1 GIF's global color table.
    const hash = createHash("sha256").update(image).digest("hex");
    const key = "imported/" + hash + ".gif";
    await env.MEDIA.put(key, image, { httpMetadata: { contentType: "image/gif" } });
    urls.push("/media/" + key);
  }
  // The normal signup flow assigns the profile ID. Attach independent galleries
  // to the synthetic reader when that profile is created by the auth trigger.
  await env.DB.prepare(`
    CREATE TRIGGER e2e_reader_gallery AFTER INSERT ON users
    WHEN NEW.email = 'reader@example.test'
    BEGIN
      INSERT INTO posts(id, title, title_search, category, bitterness, richness, sweetness, user_id)
      VALUES ('legacy-gallery-desktop', '旧ギャラリーPC', '旧ギャラリーpc', 'SWEET', 3, 3, 3, NEW.id),
             ('legacy-gallery-mobile', '旧ギャラリースマホ', '旧ギャラリースマホ', 'SWEET', 3, 3, 3, NEW.id);
      INSERT INTO images(id, post_id, url)
      SELECT posts.id || '-' || j.key, posts.id, j.value
      FROM posts CROSS JOIN json_each('${JSON.stringify(urls)}') AS j
      WHERE posts.id IN ('legacy-gallery-desktop', 'legacy-gallery-mobile');
    END
  `).run();
} finally {
  await dispose();
}
