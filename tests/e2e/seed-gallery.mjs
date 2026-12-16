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

  // Identical timestamps exercise the ID tie-breaker across page boundaries.
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO users(id, email, name)
      VALUES ('pagination-author', 'pagination@example.test', 'ページ送り検証')`),
    env.DB.prepare(`INSERT INTO shops(id, name, name_search, address, prefecture, municipality, lat, lng)
      VALUES ('pagination-shop', 'ページ送り茶房', 'ページ送り茶房', '福岡県飯塚市 テスト住所1', '福岡県', '飯塚市', 33.641, 130.68),
             ('pagination-shop-tokyo', 'ページ送り茶房', 'ページ送り茶房', '東京都新宿区 テスト住所2', '東京都', '新宿区', 35.69, 139.7)`),
    env.DB.prepare(`
      WITH RECURSIVE sequence(n) AS (VALUES (1) UNION ALL SELECT n + 1 FROM sequence WHERE n < 28)
      INSERT INTO posts(id, title, title_search, category, bitterness, richness, sweetness, user_id, shop_id, created_at)
      SELECT printf('pagination-%02d', n), printf('ページ送り用抹茶 %02d', n), printf('ページ送り用抹茶 %02d', n),
        CASE WHEN n = 4 THEN 'SWEET' ELSE 'DRINK' END,
        3, CASE WHEN n = 22 THEN 2 ELSE 4 END, 3,
        'pagination-author', CASE WHEN n = 28 THEN 'pagination-shop-tokyo' ELSE 'pagination-shop' END,
        '2020-01-01T00:00:00.000000Z'
      FROM sequence
    `),
  ]);
} finally {
  await dispose();
}
