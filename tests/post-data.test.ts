import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { and, eq, gte, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { getPlatformProxy, unstable_splitSqlQuery } from "wrangler";
import { parsePost, type PostInput } from "../src/lib/data/post-input";
import { readPosts } from "../src/lib/data/posts";
import { readProfile } from "../src/lib/data/profiles";
import { containsSearchTerm } from "../src/lib/data/search";
import { postRatings } from "../src/lib/data/taste";
import { readTitles } from "../src/lib/data/titles";
import { writePost } from "../src/lib/data/write-post";
import * as schema from "../src/lib/db/schema";

test("server post validation distinguishes cleared ratings and omitted ratings from invalid values", () => {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    title: "宇治抹茶", category: "SWEET", richness: "5", sweetness: "1", bitterness: "4", "images[]": "/abc",
  })) form.set(key, value);
  assert.equal(parsePost(form).success, true);
  for (const [key, invalid] of [["richness", "6"], ["sweetness", "2.5"], ["shopLng", "181"], ["category", "OTHER"]]) {
    const previous = form.get(key);
    form.set(key, invalid);
    assert.equal(parsePost(form).success, false);
    if (previous === null) form.delete(key);
    else form.set(key, previous);
  }
  form.set("bitterness", "");
  form.delete("sweetness");
  const optional = parsePost(form);
  assert.ok(optional.success);
  assert.equal(optional.data.bitterness, null);
  assert.equal(optional.data.sweetness, undefined);
  form.append("images[]", "/abc");
  assert.equal(parsePost(form).success, false);
});

test("D1 post batches, owner restrictions and public reads preserve relationships", { timeout: 90000 }, async t => {
  const folder = await mkdtemp(join(tmpdir(), "matcha-post-test-"));
  t.after(() => rm(folder, { force: true, recursive: true }));
  const configPath = join(folder, "wrangler.json");
  await writeFile(configPath, JSON.stringify({
    name: "matcha-post-integration", compatibility_date: "2025-11-01",
    d1_databases: [{ binding: "DB", database_name: "fixture", database_id: "11111111-1111-4111-8111-111111111111", migrations_dir: resolve("migrations") }],
  }));
  const proxy = await getPlatformProxy<{ DB: D1Database }>({ configPath, persist: false });
  t.after(() => proxy.dispose());
  for (const name of (await readdir("migrations")).filter(f => f.endsWith(".sql")).sort()) {
    const statements = unstable_splitSqlQuery(await readFile(join("migrations", name), "utf8"));
    await proxy.env.DB.batch(statements.map(query => proxy.env.DB.prepare(query)));
  }
  const db = drizzle(proxy.env.DB, { schema });
  const { users, posts, likes, shops, titles, userTitles, follows } = schema;
  const alice = crypto.randomUUID();
  const bob = crypto.randomUUID();
  const postId = crypto.randomUUID();
  await db.insert(users).values([{ id: alice, email: "alice@example.test" }, { id: bob, email: "bob@example.test" }]);
  const [granted] = await db.insert(titles).values({ name: "初投稿", type: "POST_COUNT", condition: { minPosts: 1 } }).returning();
  await db.insert(titles).values({ name: "三回", type: "POST_COUNT", condition: { minPosts: 3 } });
  const longName = "宇治の抹茶菓子とほうじ茶を提供する専門店";
  const longShop = longName + "・沖縄 Café 50%";
  await db.insert(shops).values({ id: "long-search", name: longShop, nameSearch: longShop.toLowerCase() });
  const find = (term: string) => db.select({ id: shops.id }).from(shops).where(containsSearchTerm(shops.nameSearch, term));
  for (const term of [longName, longName + "%café", longName + "_沖縄", longName + "%50\\%", "_".repeat(55) + "%"]) {
    assert.equal((await find(term)).length, term.startsWith("_") ? 0 : 1, term);
  }
  assert.equal((await find(longName + "_大阪")).length, 0);
  await db.delete(shops).where(eq(shops.id, "long-search"));
  const input: PostInput = {
    title: "宇治 Matcha Café", category: "SWEET", bitterness: 4, sweetness: 3, richness: 5, comment: "",
    shop: "茶屋", shopLat: 0, shopLng: null, urls: [`/media/imported/${"1".repeat(64)}.jpg`, `/media/imported/${"2".repeat(64)}.jpg`],
  };
  await writePost(db, alice, postId, input, false, []);
  const second = crypto.randomUUID();
  await writePost(db, bob, second, { ...input, title: "別の品", urls: [input.urls[1]] }, false, []);
  await db.update(posts).set({ bitterness: 7, richness: 3, sweetness: 10,
    bitternessRating: null, richnessRating: null, sweetnessRating: null,
  }).where(eq(posts.id, second));
  assert.equal((await db.select().from(shops)).length, 1);
  assert.equal((await db.select().from(userTitles)).length, 2);
  const collection = await readTitles(db, alice);
  assert.equal(collection.totalUnlocked, 1);
  assert.equal(collection.titlesByCategory?.POST_COUNT.find(title => title.isUnlocked)?.id, granted.id);
  await db.update(users).set({ activeTitleId: granted.id }).where(eq(users.id, alice));
  assert.deepEqual((await readProfile(db, alice))?.profile.activeTitle, { id: granted.id, name: "初投稿" });
  await db.insert(likes).values({ userId: bob, postId });
  await db.insert(follows).values({ followerId: bob, followingId: alice });
  const [post] = await readPosts(db, { viewerId: bob, where: and(
    containsSearchTerm(posts.titleSearch, "MATCHA CAFÉ"), gte(postRatings.richness, 5),
    inArray(posts.shopId, db.select({ id: shops.id }).from(shops).where(containsSearchTerm(shops.nameSearch, "茶"))),
  ) });
  assert.equal(post.id, postId);
  assert.equal(post.likeCount, 1);
  assert.equal(post.likedByViewer, true);
  assert.equal(post.shop?.lat, 0);
  assert.deepEqual(post.images.map(image => image.url), input.urls);
  assert.equal("email" in post.user, false);
  assert.equal((await readProfile(db, alice))?.followerList[0]?.id, bob);
  assert.equal((await readPosts(db, { take: 1, skip: 1 })).length, 1);
  await assert.rejects(writePost(db, bob, postId, { ...input, shop: "無効な店" }, true, []));
  assert.equal((await db.select().from(shops)).length, 1);
  assert.equal((await readPosts(db, { where: eq(posts.id, postId) }))[0].images.length, 2);
  await writePost(db, alice, postId, { ...input, urls: [input.urls[1]] }, true, post.images);
  const [edited] = await readPosts(db, { where: eq(posts.id, postId) });
  assert.equal(edited.images[0].id, post.images[1].id);
  assert.equal(edited.images.length, 1);
  await assert.rejects(writePost(db, alice, crypto.randomUUID(), {
    ...input, shop: "ロールバック", urls: ["https://example.invalid/bad.jpg"],
  }, false, []));
  assert.equal((await db.select().from(shops)).length, 1);
  assert.equal((await db.select().from(posts)).length, 2);
  // One populated profile exceeds D1's 100-bind limit for a single IN list.
  const bulk = Array.from({ length: 110 }, (_, i) => ({
    userId: alice, title: `追加 ${i}`, titleSearch: `追加 ${i}`, category: "DRINK" as const, bitterness: 1, richness: 2, sweetness: 3,
  }));
  for (let i = 0; i < bulk.length; i += 10) {
    await db.insert(posts).values(bulk.slice(i, i + 10));
  }
  const all = await readPosts(db, { where: eq(posts.userId, alice) });
  assert.equal(all.length, 111);
  assert.equal(all.find(post => post.id === postId)?.images[0].url, input.urls[1]);
  // Historical imports can exceed the new-post UI's three-image limit.
  const gallery = Array.from({ length: 140 }, (_, i) => ({
    id: `legacy-image-${i}`, postId: second, url: `/media/imported/${i.toString(16).padStart(64, "0")}.png`,
  }));
  for (let offset = 0; offset < gallery.length; offset += 25) {
    await db.insert(schema.images).values(gallery.slice(offset, offset + 25));
  }
  const [historical] = await readPosts(db, { where: eq(posts.id, second) });
  assert.equal(historical.bitterness, 4);
  assert.equal(historical.sweetness, 5);
  assert.equal(historical.richness, null);
  assert.equal(historical.legacyTaste.richness, 3);
  assert.deepEqual((await readPosts(db, { where: gte(postRatings.richness, 1) })).map(post => post.id), [postId]);
  assert.deepEqual(historical.images.slice(1), gallery);
  assert.equal(historical.images[0].url, input.urls[1]);
  const editForm = new FormData();
  editForm.set("title", "過去の投稿を編集");
  editForm.set("category", input.category);
  // Appending identical URLs below creates distinct historical records that must retain their IDs.
  await db.insert(schema.images).values({ id: "duplicate-record", postId: second, url: gallery[5].url });
  const [withDuplicate] = await readPosts(db, { where: eq(posts.id, second) });
  const originalUrls = withDuplicate.images.map(image => image.url);
  for (const url of originalUrls) editForm.append("images[]", url);
  const parsed = parsePost(editForm, originalUrls);
  assert.equal(parsed.success, true);
  if (!parsed.success) throw new Error("Expected retained historical images to pass validation");
  await writePost(db, bob, second, parsed.data, true, withDuplicate.images);
  const [saved] = await readPosts(db, { where: eq(posts.id, second) });
  assert.deepEqual(saved.images, withDuplicate.images);
  assert.equal(saved.title, "過去の投稿を編集");
  assert.equal(saved.legacyTaste.richness, 3);
  assert.equal(parsePost(editForm).success, false);
  editForm.append("images[]", `/media/post/${bob}/${crypto.randomUUID()}.png`);
  assert.equal(parsePost(editForm, originalUrls).success, false);
  editForm.delete("images[]");
  for (const url of originalUrls.slice(1)) editForm.append("images[]", url);
  editForm.set("richness", "");
  const subset = parsePost(editForm, originalUrls);
  if (!subset.success) throw new Error("Expected removing one historical image to pass validation");
  await writePost(db, bob, second, subset.data, true, saved.images);
  const [reduced] = await readPosts(db, { where: eq(posts.id, second) });
  assert.deepEqual(reduced.images, saved.images.slice(1));
  assert.equal(reduced.richness, null);
  assert.equal(reduced.legacyTaste.richness, null);
  const [original] = await db.select({ raw: posts.richness }).from(posts).where(eq(posts.id, second));
  assert.equal(original.raw, 3);
});
