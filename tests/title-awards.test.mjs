import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { drizzle } = require("drizzle-orm/d1");
const { getTableConfig } = require("drizzle-orm/sqlite-core");
const { awardUserTitles } = require("../src/lib/titleUtils.ts");
const { shops, titles, users, posts, images, follows, likes, userTitles } = require("../src/lib/db/schema.ts");

const ddl = ["0001_domain.sql", "0004_taste_ratings.sql", "0005_shop_places.sql"].map(file =>
  readFileSync(new URL("../migrations/" + file, import.meta.url), "utf8"),
).join("\n");
function database(t) {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  db.exec(ddl);
  t.after(() => db.close());
  return db;
}
test("each Drizzle column and named index exists in the applied D1 schema", t => {
  const db = database(t);
  for (const table of [shops, titles, users, posts, images, follows, likes, userTitles]) {
    const config = getTableConfig(table);
    const columns = db.prepare(`PRAGMA table_info('${config.name}')`).all();
    assert.deepEqual(columns.map(col => col.name), config.columns.map(col => col.name));
    const indexes = new Set(db.prepare(`PRAGMA index_list('${config.name}')`).all().map(index => index.name));
    for (const index of config.indexes) assert.ok(indexes.has(index.config.name), index.config.name);
  }
});
test("grant SQL includes the new post atomically, preserves threshold boundaries and isolates authors", t => {
  const db = database(t);
  db.exec("INSERT INTO users(id,email) VALUES('u','u@example.test'),('other','other@example.test')");
  const title = db.prepare("INSERT INTO titles(id,name,type,condition) VALUES(?,?,?,?)");
  for (const [id, type, rule] of [
    ["count", "POST_COUNT", {minPosts:1}], ["later", "POST_COUNT", {minPosts:2}],
    ["rich", "TASTE_RICH", {minTotal:5}], ["bitter", "TASTE_BITTER", {minTotal:4}],
    ["sweet", "TASTE_SWEET", {minTotal:3}], ["above", "TASTE_BITTER", {minTotal:5}],
    ["balance", "TASTE_BALANCE", {minTotal:1}], ["missing", "TASTE_SWEET", {}],
  ]) title.run(id, id, type, JSON.stringify(rule));
  const { sql, params } = awardUserTitles(drizzle({}), "u").toSQL();
  const grant = () => db.prepare(sql).run(...params);
  const grants = () => db.prepare("SELECT title_id FROM user_titles WHERE user_id='u' ORDER BY title_id")
    .all().map(row => row.title_id);
  const insert = "INSERT INTO posts(title,title_search,category,bitterness,richness,sweetness,bitterness_rating,richness_rating,sweetness_rating,user_id) VALUES ('tea','tea','SWEET',4,5,3,4,5,3,?)";
  db.prepare(insert).run("other");
  grant();
  assert.deepEqual(grants(), []);
  db.exec("BEGIN");
  db.prepare(insert).run("u");
  grant();
  assert.deepEqual(grants(), ["bitter","count","rich","sweet"]);
  db.exec("ROLLBACK");
  assert.deepEqual(grants(), []);
  db.prepare(insert).run("u");
  grant();
  grant();
  assert.deepEqual(grants(), ["bitter","count","rich","sweet"]);
  db.prepare(insert).run("u");
  grant();
  assert.deepEqual(grants(), ["above","bitter","count","later","rich","sweet"]);
});
test("taste queries include original five-point values and preserve unrated axes", t => {
  const { postRatings } = require("../src/lib/data/taste.ts");
  const { gte } = require("drizzle-orm");
  const db = database(t);
  db.exec("INSERT INTO users(id,email) VALUES('u','u@example.test')");
  const add = db.prepare("INSERT INTO posts(id,title,title_search,category,bitterness,richness,sweetness,richness_rating,user_id) VALUES (?,? ,?,'SWEET',3,?,3,?,'u')");
  for (const [id, raw, rating] of [
    ["old-one", 1, null], ["old-three", 3, null], ["old-five", 5, null],
    ["selected", 8, 3], ["ten", 7, null], ["unrated", 3, 0], ["zero", 0, null],
  ]) {
    add.run(id, id, id, raw, rating);
  }
  const query = drizzle({}).select({ id: posts.id, rating: postRatings.richness.as("rating") }).from(posts).orderBy(posts.id);
  const rows = db.prepare(query.toSQL().sql).all().map(row => [row.id, row.rating]);
  assert.deepEqual(rows, [
    ["old-five", 5], ["old-one", 1], ["old-three", 3], ["selected", 3],
    ["ten", 4], ["unrated", null], ["zero", null],
  ]);
  const { sql, params } = query.where(gte(postRatings.richness, 1)).toSQL();
  assert.deepEqual(db.prepare(sql).all(...params).map(row => row.id), ["old-five", "old-one", "old-three", "selected", "ten"]);
});
test("Unicode match keys retain ILIKE wildcards and literal escaped characters", t => {
  const { containsSearchTerm } = require("../src/lib/data/search.ts");
  const db = database(t);
  const write = db.prepare("INSERT INTO shops(id,name,name_search) VALUES(?,?,?)");
  for (const [id, name] of [["a", "CAFÉ 抹茶 50%"], ["b", "Cafe 抹茶 50g"], ["c", "ＡＢＣ"]]) {
    write.run(id, name, name.toLowerCase());
  }
  const query = term => {
    const { sql, params } = drizzle({}).select({ id: shops.id }).from(shops)
      .where(containsSearchTerm(shops.nameSearch, term)).orderBy(shops.id).toSQL();
    return db.prepare(sql).all(...params).map(row => row.id);
  };
  assert.deepEqual(query("café"), ["a"]);
  assert.deepEqual(query("ａｂ"), ["c"]);
  assert.deepEqual(query("抹茶"), ["a", "b"]);
  assert.deepEqual(query("50\\%"), ["a"]);
  assert.deepEqual(query("50_"), ["a", "b"]);
  assert.deepEqual(query("a%b"), []);
});
