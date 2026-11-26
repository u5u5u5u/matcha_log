import { mediaKey } from "./storageUrl";

type MediaBindings = { DB: D1Database; MEDIA: R2Bucket };

// A committed tombstone prevents a simultaneous post edit from linking an
// object after its last reference was checked and before R2 deletes its bytes.
export async function collectMedia(env: MediaBindings, url: string, cutoff: number) {
  const key = mediaKey(url);
  if (!key) return;
  const claim = await env.DB.prepare(
    `UPDATE media_objects SET state = 'deleting', touched_at = unixepoch()
     WHERE url = ? AND (state = 'deleting' OR (state IN ('ready','writing') AND touched_at <= ?))
       AND NOT EXISTS (SELECT 1 FROM images WHERE url = ?)
       AND NOT EXISTS (SELECT 1 FROM users WHERE icon_url = ?)
     RETURNING url`
  ).bind(url, cutoff, url, url).first();
  if (!claim) return;
  await env.MEDIA.delete(key);
  // Imported keys can be shared, and can reappear in an in-flight edit.
  // Keep a small tombstone for these immutable keys; ordinary UUIDs are never reused.
  const finish = key.startsWith("imported/")
    ? "UPDATE media_objects SET state = 'deleted' WHERE url = ? AND state = 'deleting'"
    : "DELETE FROM media_objects WHERE url = ? AND state = 'deleting'";
  await env.DB.prepare(finish).bind(url).run();
}

export async function sweepMedia(env: MediaBindings): Promise<void> {
  const cutoff = Math.floor(Date.now() / 1000) - 24 * 60 * 60;
  const { results } = await env.DB.prepare(
    `SELECT url FROM media_objects WHERE state = 'deleting' OR
     (state IN ('writing','ready') AND touched_at <= ?) ORDER BY touched_at LIMIT 8`
  ).bind(cutoff).all<{ url: string }>();
  await Promise.all(results.map(({url}) => collectMedia(env, url, cutoff)));
}
