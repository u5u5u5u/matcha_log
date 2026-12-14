import { and, eq, inArray, sql } from "drizzle-orm";
import type { AppDatabase } from "@/lib/db";
import { images, posts, shops } from "@/lib/db/schema";
import type { PlaceOption } from "@/lib/places";
import { awardUserTitles } from "@/lib/titleUtils";
import type { PostInput } from "./post-input";

// The action authorizes the edit and verifies R2 objects before opening this D1 batch.
export async function writePost(
  db: AppDatabase, owner: string, id: string, data: PostInput, editing: boolean,
  previous: { id: string; url: string }[],
  externalPlace?: PlaceOption,
) {
  const owned = and(eq(posts.id, id), eq(posts.userId, owner));
  const { title, category, bitterness, richness, sweetness, shopLat, shopLng, comment, urls } = data;
  const shop = data.shop.trim();
  const prefecture = data.shopPrefecture ?? null;
  const municipality = data.shopMunicipality ?? null;
  // Share a manual record only within the same area and coordinates.
  const manualId = sql<string>`(select id from shops where name = ${shop}
    and geoapify_id is null and address is null
    and prefecture is ${prefecture} and municipality is ${municipality}
    and lat is ${shopLat} and lng is ${shopLng} order by rowid limit 1)`;
  const providerId = externalPlace?.geoapifyId;
  const shopId = data.shopId ?? (providerId
    ? sql<string>`(select id from shops where geoapify_id = ${providerId})`
    : shop ? manualId : null);
  const values = {
    title, titleSearch: title.toLowerCase(), category, comment: comment || null, shopId,
    bitternessRating: bitterness === null ? 0 : bitterness,
    richnessRating: richness === null ? 0 : richness,
    sweetnessRating: sweetness === null ? 0 : sweetness,
  };
  const shopWrite = externalPlace ? db.insert(shops).values({
    name: externalPlace.name, nameSearch: externalPlace.name.toLowerCase(), address: externalPlace.address,
    lat: externalPlace.lat, lng: externalPlace.lng,
    prefecture: externalPlace.prefecture, municipality: externalPlace.municipality, geoapifyId: providerId,
  }).onConflictDoNothing({ target: shops.geoapifyId }) : !data.shopId && shop ? db.insert(shops).values({
    id: sql`coalesce(${manualId}, ${crypto.randomUUID()})`, name: shop, nameSearch: shop.toLowerCase(),
    lat: shopLat, lng: shopLng, prefecture, municipality,
  }).onConflictDoNothing({ target: shops.id }) : null;
  // Preserve the ID of each retained record, even when two imported rows refer to the same object.
  const idsByUrl = new Map<string, string[]>();
  for (const image of [...previous].reverse()) {
    const ids = idsByUrl.get(image.url);
    if (ids) ids.push(image.id);
    else idsByUrl.set(image.url, [image.id]);
  }
  const attachments = urls.map(url => ({ id: idsByUrl.get(url)?.pop() ?? crypto.randomUUID(), url }));
  // One JSON parameter keeps the bind count fixed for imported galleries. A stale
  // owner or deleted post yields NULL and rolls back the batch via images.post_id.
  const postId = editing ? sql<string>`(select id from posts where ${owned})` : id;
  const newImages = db.insert(images).select(sql`
    select json_extract(value, '$.id'), json_extract(value, '$.url'), ${postId}
    from json_each(${JSON.stringify(attachments)}) order by key
  `);
  if (editing) {
    const replace = [
      db.update(posts).set(values).where(owned),
      db.delete(images).where(inArray(images.postId, db.select({ id: posts.id }).from(posts).where(owned))),
      newImages,
    ] as const;
    if (shopWrite) await db.batch([shopWrite, ...replace]);
    else await db.batch([...replace]);
  } else {
    const insertPost = db.insert(posts).values({
      ...values, id, userId: owner,
      bitterness: bitterness ?? 0, richness: richness ?? 0, sweetness: sweetness ?? 0,
      bitternessRating: bitterness ?? 0, richnessRating: richness ?? 0, sweetnessRating: sweetness ?? 0,
    });
    const create = [insertPost, newImages, awardUserTitles(db, owner)] as const;
    if (shopWrite) await db.batch([shopWrite, ...create]);
    else await db.batch([...create]);
  }
}
