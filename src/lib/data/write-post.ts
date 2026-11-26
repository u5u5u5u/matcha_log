import { and, eq, inArray, sql } from "drizzle-orm";
import type { AppDatabase } from "@/lib/db";
import { images, posts, shops } from "@/lib/db/schema";
import { awardUserTitles } from "@/lib/titleUtils";
import type { PostInput } from "./post-input";

// The action authorizes the edit and verifies R2 objects before opening this D1 batch.
export async function writePost(
  db: AppDatabase, owner: string, id: string, data: PostInput, editing: boolean,
  previous: { id: string; url: string }[],
) {
  const owned = and(eq(posts.id, id), eq(posts.userId, owner));
  const { title, category, bitterness, richness, sweetness, shop, shopLat, shopLng, comment, urls } = data;
  // Shop names are non-unique in the source. Reuse its oldest matching row without changing that constraint.
  const shopId = sql<string>`(select id from shops where name = ${shop} order by rowid limit 1)`;
  const values = { title, titleSearch: title.toLowerCase(), category, bitterness, richness, sweetness, comment: comment || null, shopId: shop ? shopId : null };
  const upsertShop = db.insert(shops).values({
    id: sql`coalesce(${shopId}, ${crypto.randomUUID()})`, name: shop, nameSearch: shop.toLowerCase(), lat: shopLat, lng: shopLng,
  });
  const shopWrite = editing && (shopLat !== null || shopLng !== null)
    ? upsertShop.onConflictDoUpdate({ target: shops.id, set: { lat: shopLat ?? undefined, lng: shopLng ?? undefined } })
    : upsertShop.onConflictDoNothing({ target: shops.id });
  const idsByUrl = new Map(previous.map(image => [image.url, image.id]));
  // A deleted post or mismatched owner yields NULL, so the NOT NULL constraint rolls back the entire batch.
  const postId = editing ? sql<string>`(select id from posts where ${owned})` : id;
  const newImages = db.insert(images).values(urls.map(url => ({ id: idsByUrl.get(url), postId, url })));
  if (editing) {
    const replace = [
      db.update(posts).set(values).where(owned),
      db.delete(images).where(inArray(images.postId, db.select({ id: posts.id }).from(posts).where(owned))),
      newImages,
    ] as const;
    if (shop) await db.batch([shopWrite, ...replace]);
    else await db.batch([...replace]);
  } else {
    const insertPost = db.insert(posts).values({ ...values, id, userId: owner });
    const create = [insertPost, newImages, awardUserTitles(db, owner)] as const;
    if (shop) await db.batch([shopWrite, ...create]);
    else await db.batch([...create]);
  }
}
