import { japaneseAddress } from "../japanese-address";
import { and, asc, count, desc, eq, gt, lt, lte, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { AppDatabase } from "@/lib/db";
import { images, likes, posts, shops, users } from "@/lib/db/schema";
import type { PostCursor, PostPage } from "@/types/post";
import { postRatings } from "./taste";

type PostQuery = {
  where?: SQL;
  take?: number;
  skip?: number;
  viewerId?: string;
};

export function postReadQuery(db: AppDatabase, { where, take, skip = 0, viewerId }: PostQuery = {}) {
  const order = [desc(posts.createdAt), asc(posts.id)];
  const likedByViewer = viewerId
    ? sql<number>`exists (select 1 from ${likes} where ${likes.postId} = ${posts.id} and ${likes.userId} = ${viewerId})`.mapWith(Boolean)
    : sql<number>`0`.mapWith(Boolean);
  // Returning the images in the post query avoids scanning a filtered feed twice.
  // The source has no position column. D1 insertion order preserves the import or edit sequence.
  const orderedImages = sql<string>`(
    select json_group_array(json_object('id', id, 'url', url, 'postId', post_id))
    from (select id, url, post_id from ${images}
          where ${images.postId} = ${posts.id} order by rowid)
  )`.mapWith((value: string): (typeof images.$inferSelect)[] => JSON.parse(value));
  return db.select({
      id: posts.id, title: posts.title, category: posts.category, comment: posts.comment,
      ...postRatings,
      userId: posts.userId, shopId: posts.shopId, createdAt: posts.createdAt, updatedAt: posts.updatedAt,
      shopName: sql<string | null>`${shops.name}`.as("shop_name"),
      shopAddress: shops.address,
      shopLat: shops.lat,
      shopLng: shops.lng,
      shopPrefecture: shops.prefecture,
      shopMunicipality: shops.municipality,
      geoapifyId: shops.geoapifyId,
      userName: sql<string | null>`${users.name}`.as("user_name"),
      userIconUrl: users.iconUrl,
      likeCount: sql<number>`${db.$count(likes, eq(likes.postId, posts.id))}`.mapWith(Number).as("like_count"),
      likedByViewer: likedByViewer.as("liked_by_viewer"),
      images: orderedImages.as("post_images"),
    }).from(posts).innerJoin(users, eq(users.id, posts.userId))
      .leftJoin(shops, eq(shops.id, posts.shopId))
      .where(where).orderBy(...order).limit(take ?? -1).offset(skip);
}

export async function readPosts(db: AppDatabase, options: PostQuery = {}) {
  const rows = await postReadQuery(db, options);
  return rows.map(({
    shopName, shopAddress, shopLat, shopLng, shopPrefecture, shopMunicipality, geoapifyId,
    userName, userIconUrl, ...post
  }) => ({
    ...post,
    user: { id: post.userId, name: userName, iconUrl: userIconUrl },
    shop: post.shopId !== null && shopName !== null
      ? { id: post.shopId, name: shopName, address: geoapifyId ? japaneseAddress(shopAddress) : shopAddress, lat: shopLat, lng: shopLng,
        prefecture: shopPrefecture, municipality: shopMunicipality, geoapifyId }
      : null,
  }));
}

const cursorSchema = z.object({ createdAt: z.string().min(1).max(64), id: z.string().min(1).max(256) });

export async function readPostPage(
  db: AppDatabase,
  { where, take, viewerId, after }: Omit<PostQuery, "take" | "skip"> & { take: number; after?: PostCursor },
): Promise<PostPage> {
  const cursor = cursorSchema.optional().parse(after);
  const continuation = cursor && and(
    lte(posts.createdAt, cursor.createdAt),
    or(lt(posts.createdAt, cursor.createdAt), gt(posts.id, cursor.id)),
  );
  const rows = await readPosts(db, { where: and(where, continuation), take: take + 1, viewerId });
  const page = rows.slice(0, take);
  const last = page.at(-1);
  return {
    posts: page,
    nextCursor: last && rows.length > take ? { id: last.id, createdAt: last.createdAt } : null,
  };
}

export async function readLikeCount(db: AppDatabase, postId: string) {
  const [row] = await db.select({ value: count() }).from(likes).where(eq(likes.postId, postId));
  return row.value;
}
