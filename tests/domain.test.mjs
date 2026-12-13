import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

const migration = readFileSync(new URL("../migrations/0001_domain.sql", import.meta.url), "utf8");
const seed = readFileSync(new URL("../scripts/seed-titles.sql", import.meta.url), "utf8");

function database(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec("PRAGMA foreign_keys=ON; PRAGMA recursive_triggers=ON;");
  db.exec(migration);
  return db;
}
const createPost = `INSERT INTO posts(id,title,title_search,category,bitterness,richness,sweetness,user_id,shop_id)
  VALUES ('post','Matcha','matcha','DRINK',1,5,10,'one','shop')`;
function addPost(db) {
  db.exec("INSERT INTO users(id,email) VALUES('one','one@example.test'),('two','two@example.test')");
  db.exec("INSERT INTO shops(id,name,name_search) VALUES('shop','Tea','tea')");
  db.exec(createPost);
}
test("all 8 domain tables enforce relational integrity and preserve historical values", t => {
  const db = database(t);
  assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE type='table'").get().n, 8);
  addPost(db);
  db.exec("INSERT INTO images(url,post_id) VALUES('/media/post.jpg','post')");
  db.exec("INSERT INTO likes(user_id,post_id) VALUES('two','post')");
  db.exec("INSERT INTO follows(follower_id,following_id) VALUES('two','one')");
  const like = db.prepare("SELECT * FROM likes").get();
  assert.match(like.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.match(like.created_at, /^\d{4}-\d{2}-\d{2}T\d\d:\d\d:\d\d\.\d{6}Z$/);
  assert.throws(() => db.exec("INSERT INTO likes(user_id,post_id) VALUES('two','post')"), /UNIQUE/);
  assert.throws(() => db.exec("INSERT INTO follows(follower_id,following_id) VALUES('two','one')"), /UNIQUE/);
  assert.throws(() => db.exec("INSERT INTO images(url,post_id) VALUES('a','absent')"), /FOREIGN KEY/);
  assert.throws(() => db.exec("UPDATE posts SET category='invalid'"), /CHECK/);
  assert.throws(() => db.exec("UPDATE posts SET sweetness=1.5"), /CHECK/);
  assert.equal(db.prepare("SELECT sweetness FROM posts").get().sweetness, 10);
  db.exec("DELETE FROM shops WHERE id='shop'");
  assert.equal(db.prepare("SELECT shop_id FROM posts").get().shop_id, null);
  db.exec("DELETE FROM users WHERE id='one'");
  for (const table of ["posts", "images", "likes", "follows"]) {
    assert.equal(db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n, 0, table);
  }
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
});
test("timestamps preserve imported microseconds and are touched on writes", t => {
  const db = database(t);
  const historical = "2025-05-23T06:12:32.900001Z";
  db.prepare("INSERT INTO users(id,email,updated_at) VALUES ('one','one@example.test',?)").run(historical);
  assert.equal(db.prepare("SELECT updated_at FROM users").get().updated_at, historical);
  assert.equal(db.prepare("SELECT name FROM users").get().name, null);
  db.exec("UPDATE users SET name='ゆうご' WHERE id='one'");
  assert.notEqual(db.prepare("SELECT updated_at FROM users").get().updated_at, historical);
  db.prepare("UPDATE users SET name=NULL, updated_at=? WHERE id='one'").run(historical);
  assert.equal(db.prepare("SELECT updated_at FROM users").get().updated_at, historical);
});
test("seed is idempotent, title links and active title keep original delete semantics", t => {
  const db = database(t);
  db.exec(seed);
  const titles = db.prepare("SELECT id FROM titles ORDER BY id").all();
  assert.equal(titles.length, 21);
  db.exec(seed);
  assert.deepEqual(db.prepare("SELECT id FROM titles ORDER BY id").all(), titles);
  const id = titles[0].id;
  db.prepare("INSERT INTO users(id,email,active_title_id) VALUES ('one','one@example.test',?)").run(id);
  db.prepare("INSERT INTO user_titles(user_id,title_id) VALUES('one',?)").run(id);
  assert.throws(() => db.prepare("INSERT INTO user_titles(user_id,title_id) VALUES('one',?)").run(id), /UNIQUE/);
  assert.throws(() => db.prepare("UPDATE titles SET condition='{' WHERE id=?").run(id), /CHECK/);
  db.prepare("DELETE FROM titles WHERE id=?").run(id);
  assert.equal(db.prepare("SELECT count(*) AS n FROM user_titles").get().n, 0);
  assert.equal(db.prepare("SELECT active_title_id FROM users").get().active_title_id, null);
});
test("feed and title total queries use their indexes", t => {
  const db = database(t);
  for (const [query, index] of [
    ["SELECT id FROM posts ORDER BY created_at DESC,id LIMIT 10", "idx_posts_created"],
    ["SELECT count(*),sum(richness) FROM posts WHERE user_id='u'", "idx_posts_user_created"],
    ["SELECT title_id FROM user_titles WHERE user_id='u'", "uq_user_titles_pair"],
  ]) {
    assert.ok(db.prepare("EXPLAIN QUERY PLAN " + query).all().some(row => row.detail.includes(index)), index);
  }
});
