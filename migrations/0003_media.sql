-- Insert the intent before writing to R2. The scheduled collector retries if a
-- request is interrupted between a D1 commit and an R2 write or deletion.
CREATE TABLE media_objects (
  url TEXT PRIMARY KEY NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('writing', 'ready', 'linked', 'deleting', 'deleted')),
  touched_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX media_objects_sweep ON media_objects(state, touched_at);
CREATE INDEX media_image_refs ON images(url);
CREATE INDEX media_icon_refs ON users(icon_url);

CREATE TRIGGER media_images_check_insert
BEFORE INSERT ON images
WHEN NEW.url IS NOT NULL AND NEW.url <> ''
BEGIN
  SELECT CASE
    WHEN NEW.url GLOB '/media/imported/*' AND NOT EXISTS (
      SELECT 1 FROM media_objects WHERE url = NEW.url AND state IN ('deleting','deleted')
    ) THEN NULL
    WHEN substr(NEW.url, 1, length('/media/post/' || (SELECT user_id FROM posts WHERE id = NEW.post_id) || '/'))
          = '/media/post/' || (SELECT user_id FROM posts WHERE id = NEW.post_id) || '/' AND EXISTS (
      SELECT 1 FROM media_objects WHERE url = NEW.url AND state IN ('ready','linked')
    ) THEN NULL
    ELSE RAISE(ABORT, 'invalid media attachment')
  END;
END;

CREATE TRIGGER media_images_check_update
BEFORE UPDATE OF url, post_id ON images
WHEN NEW.url IS NOT NULL AND NEW.url <> ''
BEGIN
  SELECT CASE
    WHEN NEW.url GLOB '/media/imported/*' AND NOT EXISTS (
      SELECT 1 FROM media_objects WHERE url = NEW.url AND state IN ('deleting','deleted')
    ) THEN NULL
    WHEN substr(NEW.url, 1, length('/media/post/' || (SELECT user_id FROM posts WHERE id = NEW.post_id) || '/'))
          = '/media/post/' || (SELECT user_id FROM posts WHERE id = NEW.post_id) || '/' AND EXISTS (
      SELECT 1 FROM media_objects WHERE url = NEW.url AND state IN ('ready','linked')
    ) THEN NULL
    ELSE RAISE(ABORT, 'invalid media attachment')
  END;
END;

CREATE TRIGGER media_images_link_insert
AFTER INSERT ON images
WHEN NEW.url IS NOT NULL AND NEW.url <> ''
BEGIN
  INSERT INTO media_objects (url, state) VALUES (NEW.url, 'linked')
  ON CONFLICT(url) DO UPDATE SET state = 'linked', touched_at = unixepoch();
END;

CREATE TRIGGER media_images_link_update
AFTER UPDATE OF url ON images
WHEN NEW.url IS NOT NULL AND NEW.url <> ''
BEGIN
  INSERT INTO media_objects (url, state) VALUES (NEW.url, 'linked')
  ON CONFLICT(url) DO UPDATE SET state = 'linked', touched_at = unixepoch();
END;

CREATE TRIGGER media_images_unlink_delete
AFTER DELETE ON images
WHEN OLD.url IS NOT NULL AND OLD.url <> ''
BEGIN
  UPDATE media_objects SET state = 'ready', touched_at = 0
  WHERE url = OLD.url AND state = 'linked'
    AND NOT EXISTS (SELECT 1 FROM images WHERE url = OLD.url)
    AND NOT EXISTS (SELECT 1 FROM users WHERE icon_url = OLD.url);
END;

CREATE TRIGGER media_images_unlink_update
AFTER UPDATE OF url ON images
WHEN OLD.url IS NOT NULL AND OLD.url <> ''
BEGIN
  UPDATE media_objects SET state = 'ready', touched_at = 0
  WHERE url = OLD.url AND state = 'linked'
    AND NOT EXISTS (SELECT 1 FROM images WHERE url = OLD.url)
    AND NOT EXISTS (SELECT 1 FROM users WHERE icon_url = OLD.url);
END;

CREATE TRIGGER media_users_check_insert
BEFORE INSERT ON users
WHEN NEW.icon_url IS NOT NULL AND NEW.icon_url <> ''
BEGIN
  SELECT CASE
    WHEN NEW.icon_url GLOB '/media/imported/*' AND NOT EXISTS (
      SELECT 1 FROM media_objects WHERE url = NEW.icon_url AND state IN ('deleting','deleted')
    ) THEN NULL
    WHEN substr(NEW.icon_url, 1, length('/media/icon/' || NEW.id || '/'))
          = '/media/icon/' || NEW.id || '/' AND EXISTS (
      SELECT 1 FROM media_objects WHERE url = NEW.icon_url AND state IN ('ready','linked')
    ) THEN NULL
    ELSE RAISE(ABORT, 'invalid media attachment')
  END;
END;

CREATE TRIGGER media_users_check_update
BEFORE UPDATE OF icon_url ON users
WHEN NEW.icon_url IS NOT NULL AND NEW.icon_url <> ''
BEGIN
  SELECT CASE
    WHEN NEW.icon_url GLOB '/media/imported/*' AND NOT EXISTS (
      SELECT 1 FROM media_objects WHERE url = NEW.icon_url AND state IN ('deleting','deleted')
    ) THEN NULL
    WHEN substr(NEW.icon_url, 1, length('/media/icon/' || NEW.id || '/'))
          = '/media/icon/' || NEW.id || '/' AND EXISTS (
      SELECT 1 FROM media_objects WHERE url = NEW.icon_url AND state IN ('ready','linked')
    ) THEN NULL
    ELSE RAISE(ABORT, 'invalid media attachment')
  END;
END;

CREATE TRIGGER media_users_link_insert
AFTER INSERT ON users
WHEN NEW.icon_url IS NOT NULL AND NEW.icon_url <> ''
BEGIN
  INSERT INTO media_objects (url, state) VALUES (NEW.icon_url, 'linked')
  ON CONFLICT(url) DO UPDATE SET state = 'linked', touched_at = unixepoch();
END;

CREATE TRIGGER media_users_link_update
AFTER UPDATE OF icon_url ON users
WHEN NEW.icon_url IS NOT NULL AND NEW.icon_url <> ''
BEGIN
  INSERT INTO media_objects (url, state) VALUES (NEW.icon_url, 'linked')
  ON CONFLICT(url) DO UPDATE SET state = 'linked', touched_at = unixepoch();
END;

CREATE TRIGGER media_users_unlink_delete
AFTER DELETE ON users
WHEN OLD.icon_url IS NOT NULL AND OLD.icon_url <> ''
BEGIN
  UPDATE media_objects SET state = 'ready', touched_at = 0
  WHERE url = OLD.icon_url AND state = 'linked'
    AND NOT EXISTS (SELECT 1 FROM images WHERE url = OLD.icon_url)
    AND NOT EXISTS (SELECT 1 FROM users WHERE icon_url = OLD.icon_url);
END;

CREATE TRIGGER media_users_unlink_update
AFTER UPDATE OF icon_url ON users
WHEN OLD.icon_url IS NOT NULL AND OLD.icon_url <> ''
BEGIN
  UPDATE media_objects SET state = 'ready', touched_at = 0
  WHERE url = OLD.icon_url AND state = 'linked'
    AND NOT EXISTS (SELECT 1 FROM images WHERE url = OLD.icon_url)
    AND NOT EXISTS (SELECT 1 FROM users WHERE icon_url = OLD.icon_url);
END;
