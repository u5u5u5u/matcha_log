import { getCloudflareContext } from "@opennextjs/cloudflare";
import { collectMedia } from "./mediaGc";
import { mediaKey, ownsMedia, type MediaKind } from "./storageUrl";

export async function assertAttachableMedia(
  owner: string, kind: MediaKind, urls: string[], existingUrls: string[] = [],
): Promise<void> {
  const { env } = await getCloudflareContext({ async: true });
  await Promise.all([...new Set(urls)].map(async (url) => {
    const key = mediaKey(url);
    if (!key || (!ownsMedia(key, owner, kind) && !(key.startsWith("imported/") && existingUrls.includes(url)))) {
      throw new Error("この画像は使用できません");
    }
    // The write-side triggers repeat the state/owner checks atomically with
    // the attachment insert, including when cleanup races with this R2 HEAD.
    if (!await env.MEDIA.head(key)) throw new Error("画像が見つかりません");
  }));
}

export async function releaseRemovedMedia(previousUrls: string[], retainedUrls: string[]) {
  const removed = [...new Set(previousUrls)].filter((url) => !retainedUrls.includes(url));
  if (!removed.length) return;
  try {
    const { env } = await getCloudflareContext({ async: true });
    // Deleting a historical gallery may queue hundreds of keys. The cron drains the rest.
    await Promise.all(removed.slice(0, 8).map((url) => collectMedia(env, url, 0)));
  } catch {
    // The committed trigger already queued these keys for the scheduled sweep.
    console.warn("Media cleanup deferred");
  }
}
