"use server";

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { writePost } from "@/lib/data/write-post";
import { parsePost } from "@/lib/data/post-input";
import { getGeoapifyPlace } from "@/lib/data/geoapify";
import { readLikeCount, readPostPage, readPosts } from "@/lib/data/posts";
import { getDb } from "@/lib/db";
import { follows, images, likes, posts, shops } from "@/lib/db/schema";
import { assertAttachableMedia, releaseRemovedMedia } from "@/lib/media";
import type { PostCursor } from "@/types/post";

export async function getPosts(after?: PostCursor, following = false) {
  try {
    const viewer = await getCurrentUser();
    const db = await getDb();
    if (following && !viewer) return { posts: [], nextCursor: null, myId: null };
    const where = following && viewer
      ? inArray(posts.userId, db.select({ id: follows.followingId }).from(follows)
        .where(eq(follows.followerId, viewer.id)))
      : undefined;
    const page = await readPostPage(db, { where, take: 10, viewerId: viewer?.id, after });
    return { ...page, myId: viewer?.id ?? null };
  } catch {
    return { error: "投稿の取得に失敗しました" };
  }
}

/** Data for the edit form. Only the author may open it. */
export async function getPostById(id: string) {
  try {
    const user = await getCurrentUser();
    if (!user) return { error: "認証が必要です" };
    const db = await getDb();
    const [post] = await readPosts(db, { where: and(eq(posts.id, id), eq(posts.userId, user.id)), viewerId: user.id });
    return post ? { post } : { error: "編集できる投稿が見つかりません" };
  } catch {
    return { error: "投稿の取得に失敗しました" };
  }
}

function revalidatePost(id: string) {
  revalidatePath("/posts");
  revalidatePath("/search");
  revalidatePath(`/post/${id}`);
  revalidatePath("/me");
}

async function savePost(form: FormData, editId?: string) {
  const viewer = await getCurrentUser();
  if (!viewer) return { error: "認証が必要です" };

  const db = await getDb();
  const id = editId ?? crypto.randomUUID();
  const owned = and(eq(posts.id, id), eq(posts.userId, viewer.id));
  let previousImages: { id: string; url: string }[] = [];
  if (editId !== undefined) {
    const [post] = await readPosts(db, { where: owned });
    if (!post) return { error: "編集できる投稿が見つかりません" };
    previousImages = post.images;
  }

  const previous = previousImages.map(image => image.url);
  const parsed = parsePost(form, previous);
  if (!parsed.success) return { error: "投稿内容・画像・評価を確認してください" };
  const data = parsed.data;
  let externalPlace;
  if (data.geoapifyId) {
    const [stored] = await db.select({ id: shops.id }).from(shops)
      .where(eq(shops.geoapifyId, data.geoapifyId)).limit(1);
    if (stored) data.shopId = stored.id;
    else {
      const { env } = await getCloudflareContext({ async: true });
      externalPlace = env.GEOAPIFY_API_KEY
        ? await getGeoapifyPlace(env.GEOAPIFY_API_KEY, data.geoapifyId).catch(() => null)
        : null;
      if (!externalPlace) return { error: "選んだお店の情報を取得できませんでした。場所を選び直してください。" };
    }
  }
  // Already-linked images have passed storage checks; verify only newly attached objects.
  const retained = new Set(previous);
  await assertAttachableMedia(viewer.id, "post", parsed.data.urls.filter(url => !retained.has(url)));
  await writePost(db, viewer.id, id, data, editId !== undefined, previousImages, externalPlace);
  if (editId !== undefined) await releaseRemovedMedia(previous, parsed.data.urls);
  revalidatePost(id);
  return { ok: true, post: { id } };
}

export async function createPost(form: FormData) {
  try {
    return await savePost(form);
  } catch {
    return { error: "投稿の作成に失敗しました" };
  }
}

export async function updatePost(id: string, form: FormData) {
  try {
    return await savePost(form, id);
  } catch {
    return { error: "投稿の更新に失敗しました" };
  }
}

export async function deletePost(id: string) {
  try {
    const user = await getCurrentUser();
    if (!user) return { error: "認証が必要です" };
    const db = await getDb();
    const owned = and(eq(posts.id, id), eq(posts.userId, user.id));
    const [previous, deleted] = await db.batch([
      db.select({ url: images.url }).from(images).innerJoin(posts, eq(posts.id, images.postId)).where(owned),
      db.delete(posts).where(owned).returning({ id: posts.id }),
    ]);
    if (!deleted.length) return { error: "削除できる投稿が見つかりません" };
    await releaseRemovedMedia(previous.map(image => image.url), []);
    revalidatePost(id);
    return { ok: true };
  } catch {
    return { error: "投稿の削除に失敗しました" };
  }
}

async function setLike(postId: string, liked: boolean) {
  try {
    const user = await getCurrentUser();
    if (!user) return { error: "認証が必要です" };
    const db = await getDb();
    if (liked) {
      await db.insert(likes).values({ postId, userId: user.id })
        .onConflictDoNothing({ target: [likes.userId, likes.postId] });
    } else {
      await db.delete(likes).where(and(eq(likes.userId, user.id), eq(likes.postId, postId)));
    }
    revalidatePost(postId);
    return { ok: true, likeCount: await readLikeCount(db, postId) };
  } catch {
    return { error: "いいねの更新に失敗しました" };
  }
}

export async function likePost(postId: string) {
  return setLike(postId, true);
}

export async function unlikePost(postId: string) {
  return setLike(postId, false);
}
