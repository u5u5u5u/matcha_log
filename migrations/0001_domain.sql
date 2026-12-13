-- Application data only. Source session/reset tokens have no authority in the new service.
CREATE TABLE shops (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab',1+(random() & 3),1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6)))),
  name TEXT NOT NULL,
  name_search TEXT NOT NULL,
  address TEXT,
  lat REAL,
  lng REAL
);
CREATE INDEX idx_shops_name ON shops(name);

CREATE TABLE titles (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab',1+(random() & 3),1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6)))),
  name TEXT NOT NULL UNIQUE,
  description TEXT,
  type TEXT NOT NULL CONSTRAINT title_type CHECK (type IN ('POST_COUNT','TASTE_BITTER','TASTE_RICH','TASTE_SWEET','TASTE_BALANCE')),
  condition TEXT NOT NULL CONSTRAINT title_condition_json CHECK (json_valid(condition)),
  rarity TEXT NOT NULL DEFAULT 'COMMON' CONSTRAINT title_rarity CHECK (rarity IN ('COMMON','RARE','EPIC','LEGENDARY')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f000Z','now'))
);

CREATE TABLE users (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab',1+(random() & 3),1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6)))),
  email TEXT NOT NULL UNIQUE,
  name TEXT,
  icon_url TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f000Z','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f000Z','now')),
  active_title_id TEXT REFERENCES titles(id) ON DELETE SET NULL
);
CREATE INDEX idx_users_active_title ON users(active_title_id);

CREATE TABLE posts (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab',1+(random() & 3),1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6)))),
  title TEXT NOT NULL,
  title_search TEXT NOT NULL,
  category TEXT NOT NULL CONSTRAINT post_category CHECK (category IN ('SWEET','DRINK')),
  comment TEXT,
  bitterness INTEGER NOT NULL,
  richness INTEGER NOT NULL,
  sweetness INTEGER NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  shop_id TEXT REFERENCES shops(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f000Z','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f000Z','now')),
  CONSTRAINT post_ratings_integer CHECK (typeof(bitterness) = 'integer' AND typeof(richness) = 'integer' AND typeof(sweetness) = 'integer')
);
CREATE INDEX idx_posts_created ON posts(created_at DESC, id);
CREATE INDEX idx_posts_user_created ON posts(user_id, created_at DESC, id);
CREATE INDEX idx_posts_shop ON posts(shop_id);

CREATE TABLE images (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab',1+(random() & 3),1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6)))),
  url TEXT NOT NULL,
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE
);
CREATE INDEX idx_images_post ON images(post_id);

CREATE TABLE follows (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab',1+(random() & 3),1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6)))),
  follower_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  following_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f000Z','now'))
);
CREATE UNIQUE INDEX uq_follows_pair ON follows(follower_id, following_id);
CREATE INDEX idx_follows_following ON follows(following_id);

CREATE TABLE likes (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab',1+(random() & 3),1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6)))),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f000Z','now'))
);
CREATE UNIQUE INDEX uq_likes_pair ON likes(user_id, post_id);
CREATE INDEX idx_likes_post ON likes(post_id);

CREATE TABLE user_titles (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab',1+(random() & 3),1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6)))),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title_id TEXT NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
  unlocked_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f000Z','now'))
);
CREATE UNIQUE INDEX uq_user_titles_pair ON user_titles(user_id, title_id);
CREATE INDEX idx_user_titles_title ON user_titles(title_id);

-- UPDATE OF excludes the trigger's own timestamp-only write, even with recursive triggers enabled.
CREATE TRIGGER touch_users AFTER UPDATE OF name, email, icon_url, active_title_id ON users
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE users SET updated_at = strftime('%Y-%m-%dT%H:%M:%f000Z','now') WHERE id = NEW.id;
END;
CREATE TRIGGER touch_posts AFTER UPDATE OF title, category, comment, bitterness, richness, sweetness, user_id, shop_id ON posts
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE posts SET updated_at = strftime('%Y-%m-%dT%H:%M:%f000Z','now') WHERE id = NEW.id;
END;
