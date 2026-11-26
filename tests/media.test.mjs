import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
const require = createRequire(import.meta.url);
const { MAX_FILE_SIZE, servingMime, validateImage } = require("../src/lib/mediaType.ts");
const { mediaKey, ownsMedia } = require("../src/lib/storageUrl.ts");

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+dVxkAAAAASUVORK5CYII=", "base64");
const uploaded = "/media/post/u1/5dd21228-0888-402b-8bcd-7ecb3b070728.png";
const imported = "/media/imported/" + "1".repeat(64) + ".png";

test("allow only canonical public R2 keys with the expected owner and kind", () => {
  assert.equal(ownsMedia(mediaKey(uploaded), "u1", "post"), true);
  assert.equal(ownsMedia(mediaKey(uploaded), "u2", "post"), false);
  assert.equal(ownsMedia(mediaKey(uploaded), "u1", "icon"), false);
  assert.ok(mediaKey(imported));
  for (const url of ["/media/archive/private.png", uploaded + "?key=x", "https://other.test" + uploaded,
    uploaded.replace("/u1/", "/../"), uploaded.replace("u1", "u1%2F.."), imported.replace(".png", ".svg")]) {
    assert.equal(mediaKey(url), null);
  }
});

test("header, MIME, size and HEIF brand validation", () => {
  assert.deepEqual(validateImage(png, "image/png"), { ext: "png", mime: "image/png" });
  assert.equal(validateImage(png, "image/gif"), null);
  assert.equal(validateImage(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), "image/png"), null);
  assert.equal(validateImage(Buffer.from([]), "image/jpeg"), null);
  const oversized = Buffer.alloc(MAX_FILE_SIZE + 1);
  png.copy(oversized);
  assert.equal(validateImage(oversized, "image/png"), null);
  const heif = Buffer.from("00000018667479706d696631000000006d69663168656963", "hex");
  assert.deepEqual(validateImage(heif, "image/heif"), { ext: "heic", mime: "image/heic" });
  assert.equal(servingMime("imported/a.png", "text/html"), null);
  assert.equal(servingMime("imported/a.jpg", "image/jpeg; param=1"), "image/jpeg");
});

function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec("PRAGMA foreign_keys=ON");
  for (const file of ["0001_domain.sql", "0002_auth.sql", "0003_media.sql"]) {
    db.exec(readFileSync(new URL("../migrations/" + file, import.meta.url), "utf8"));
  }
  db.exec("INSERT INTO users(id,email) VALUES ('u1','1@example.test'),('u2','2@example.test')");
  db.exec("INSERT INTO posts(id,title,title_search,category,bitterness,richness,sweetness,user_id) VALUES ('p1','a','a','DRINK',3,3,3,'u1'),('p2','b','b','SWEET',3,3,3,'u2')");
  return db;
}

test("owner, kind and readiness enforced inside D1 write transaction", (t) => {
  const db = fixture(t);
  const attach = db.prepare("INSERT INTO images(post_id,url) VALUES (?,?)");
  assert.throws(() => attach.run("p1", uploaded));
  db.prepare("INSERT INTO media_objects(url,state) VALUES (?, 'writing')").run(uploaded);
  assert.throws(() => attach.run("p1", uploaded));
  db.prepare("UPDATE media_objects SET state='ready' WHERE url=?").run(uploaded);
  assert.throws(() => attach.run("p2", uploaded));
  assert.throws(() => db.prepare("UPDATE users SET icon_url=? WHERE id='u1'").run(uploaded));
  attach.run("p1", uploaded);
  assert.equal(db.prepare("SELECT state FROM media_objects WHERE url=?").get(uploaded).state, "linked");
  db.exec("DELETE FROM posts WHERE id='p1'");
  const row = db.prepare("SELECT state,touched_at FROM media_objects WHERE url=?").get(uploaded);
  assert.equal(row.state, "ready");
  assert.equal(row.touched_at, 0);
});

test("shared legacy object remains linked until the final reference is gone", (t) => {
  const db = fixture(t);
  db.prepare("INSERT INTO images(post_id,url) VALUES ('p1',?)").run(imported);
  db.prepare("UPDATE users SET icon_url=? WHERE id='u2'").run(imported);
  db.exec("DELETE FROM posts WHERE id='p1'");
  const state = db.prepare("SELECT state FROM media_objects WHERE url=?");
  assert.equal(state.get(imported).state, "linked");
  db.exec("UPDATE users SET icon_url=NULL WHERE id='u2'");
  assert.equal(state.get(imported).state, "ready");
  for (const value of ["deleting", "deleted"]) {
    db.prepare("UPDATE media_objects SET state=? WHERE url=?").run(value, imported);
    assert.throws(() => db.prepare("UPDATE users SET icon_url=? WHERE id='u1'").run(imported));
  }
});
