import { asc, count, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import type { AppDatabase } from "@/lib/db";
import { images, likes, posts, shops, users } from "@/lib/db/schema";

type PostQuery = {
  where?: SQL;
  take?: number;
  skip?: number;
  viewerId?: string;
};

/** Read the selected page and its images in a single D1 snapshot, including when a profile has over 100 posts. */
export async function readPosts(db: AppDatabase, { where, take, skip = 0, viewerId }: PostQuery = {}) {
  const order = [desc(posts.createdAt), asc(posts.id)];
  const page = db.select({ id: posts.id }).from(posts).where(where)
    .orderBy(...order).limit(take ?? -1).offset(skip);
  const likedByViewer = viewerId
    ? sql<number>`exists (select 1 from ${likes} where ${likes.postId} = ${posts.id} and ${likes.userId} = ${viewerId})`.mapWith(Boolean)
    : sql<number>`0`.mapWith(Boolean);
  // D1 batch returns keyed rows. Give every joined expression a unique name, including constant expressions.
  const [rows, media] = await db.batch([
    db.select({
      id: posts.id, title: posts.title, category: posts.category, comment: posts.comment,
      bitterness: posts.bitterness, richness: posts.richness, sweetness: posts.sweetness,
      userId: posts.userId, shopId: posts.shopId, createdAt: posts.createdAt, updatedAt: posts.updatedAt,
      shopName: sql<string | null>`${shops.name}`.as("shop_name"),
      shopAddress: shops.address,
      shopLat: shops.lat,
      shopLng: shops.lng,
      userName: sql<string | null>`${users.name}`.as("user_name"),
      userIconUrl: users.iconUrl,
      likeCount: sql<number>`${db.$count(likes, eq(likes.postId, posts.id))}`.mapWith(Number).as("like_count"),
      likedByViewer: likedByViewer.as("liked_by_viewer"),
    }).from(posts).innerJoin(users, eq(users.id, posts.userId))
      .leftJoin(shops, eq(shops.id, posts.shopId))
      .where(where).orderBy(...order).limit(take ?? -1).offset(skip),
    db.select().from(images).where(inArray(images.postId, page))
      .orderBy(images.postId, sql`${images}.rowid`),
  ]);

  const byPost = new Map<string, typeof media>();
  for (const image of media) {
    const group = byPost.get(image.postId);
    if (group) group.push(image);
    else byPost.set(image.postId, [image]);
  }
  return rows.map(({ shopName, shopAddress, shopLat, shopLng, userName, userIconUrl, ...post }) => ({
    ...post,
    user: { id: post.userId, name: userName, iconUrl: userIconUrl },
    shop: post.shopId !== null && shopName !== null
      ? { id: post.shopId, name: shopName, address: shopAddress, lat: shopLat, lng: shopLng } : null,
    images: byPost.get(post.id) ?? [],
  }));
}

export async function readLikeCount(db: AppDatabase, postId: string) {
  const [row] = await db.select({ value: count() }).from(likes).where(eq(likes.postId, postId));
  return row.value;
}
