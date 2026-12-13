import { MAX_FILE_SIZE, validateImage, servingMime } from "./mediaType";
import { mediaKey, type MediaKind } from "./storageUrl";

type MediaBindings = { DB: D1Database; MEDIA: R2Bucket };

export async function storeMedia(env: MediaBindings, userId: string, kind: MediaKind, file: File) {
  if (file.size === 0 || file.size > MAX_FILE_SIZE) {
    return { error: "空の画像、または4MBを超える画像はアップロードできません" };
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const format = validateImage(bytes, file.type);
  if (!format) return { error: "対応する形式の画像を選んでください" };
  const key = `${kind}/${userId}/${crypto.randomUUID()}.${format.ext}`;
  const url = `/media/${key}`;
  if (!mediaKey(url)) throw new Error("Invalid media owner");
  await env.DB.prepare("INSERT INTO media_objects (url, state) VALUES (?, 'writing')").bind(url).run();
  await env.MEDIA.put(key, bytes, { httpMetadata: { contentType: format.mime } });
  const ready = await env.DB.prepare(
    "UPDATE media_objects SET state = 'ready' WHERE url = ? AND state = 'writing' RETURNING url"
  ).bind(url).first();
  if (!ready) throw new Error("Upload expired");
  return { url };
}

export async function readMedia(env: MediaBindings, request: Request, url: string) {
  const key = mediaKey(url);
  if (!key) return new Response(null, { status: 404 });

  const visible = await env.DB.prepare(
    "SELECT 1 FROM media_objects WHERE url = ? AND state = 'linked'"
  ).bind(url).first();
  if (!visible) return new Response(null, { status: 404 });
  const object = request.method === "HEAD" ? await env.MEDIA.head(key) : await env.MEDIA.get(key);
  if (!object) return new Response(null, { status: 404 });
  const mime = servingMime(key, object.httpMetadata?.contentType);
  if (!mime) return new Response(null, { status: 415 });

  const headers = new Headers({
    "Content-Type": mime,
    "ETag": object.httpEtag,
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Cache-Control": "public, max-age=3600",
  });
  const tags = request.headers.get("if-none-match")?.split(",").map((tag) => tag.trim().replace(/^W\//, ""));
  if (tags?.includes(object.httpEtag) || tags?.includes("*")) return new Response(null, { status: 304, headers });
  headers.set("Content-Length", String(object.size));
  const body = "body" in object ? (object as R2ObjectBody).body : null;
  return new Response(body, { headers });
}


// The importer hashes the inventory URL into the R2 key. Resolve old gallery
// links against that registry without fetching requests to a user-supplied host.
export async function importedMediaUrl(db: D1Database, original: string): Promise<string | null> {
  let url: URL;
  try {
    url = new URL(original);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) return null;
  for (const identity of new Set([original, url.href])) {
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(identity));
    const digest = Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, "0")).join("");
    const keys = ["jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "avif"]
      .map((extension) => `/media/imported/${digest}.${extension}`);
    const row = await db.prepare(
      "SELECT url FROM media_objects WHERE url IN (?, ?, ?, ?, ?, ?, ?, ?) AND state='linked' LIMIT 1"
    ).bind(...keys).first<{ url: string }>();
    if (row && mediaKey(row.url)) return row.url;
  }
  return null;
}
