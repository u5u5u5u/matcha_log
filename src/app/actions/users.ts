"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { readPosts } from "@/lib/data/posts";
import { readProfile } from "@/lib/data/profiles";
import { getDb } from "@/lib/db";
import { follows, posts } from "@/lib/db/schema";

export async function getUserProfile(userId: string) {
  try {
    const db = await getDb();
    const [viewer, social, ownPosts] = await Promise.all([
      getCurrentUser(), readProfile(db, userId), readPosts(db, { where: eq(posts.userId, userId) }),
    ]);
    if (!social) return { error: "ユーザーが見つかりません" } as const;
    return {
      user: social.profile, posts: ownPosts, followingList: social.followingList, followerList: social.followerList,
      initialIsFollowing: social.followerList.some(user => user.id === viewer?.id),
      showFollowButton: !!viewer && viewer.id !== userId,
    };
  } catch {
    return { error: "データの取得に失敗しました" } as const;
  }
}

export type UserProfileResult = Awaited<ReturnType<typeof getUserProfile>>;

async function setFollowing(targetId: string, following: boolean) {
  try {
    const viewer = await getCurrentUser();
    if (!viewer) return { error: "認証が必要です" };
    if (viewer.id === targetId) return { error: "自分はフォローできません" };
    const db = await getDb();
    if (following) {
      await db.insert(follows).values({ followerId: viewer.id, followingId: targetId })
        .onConflictDoNothing({ target: [follows.followerId, follows.followingId] });
    } else {
      await db.delete(follows).where(and(eq(follows.followerId, viewer.id), eq(follows.followingId, targetId)));
    }
    revalidatePath(`/user/${targetId}`);
    revalidatePath("/me");
    return { ok: true };
  } catch {
    return { error: "フォロー状態の変更に失敗しました" };
  }
}

export async function followUser(userId: string) {
  return setFollowing(userId, true);
}

export async function unfollowUser(userId: string) {
  return setFollowing(userId, false);
}

export async function checkIsFollowing(userId: string) {
  try {
    const viewer = await getCurrentUser();
    if (!viewer || viewer.id === userId) return { isFollowing: false };
    const db = await getDb();
    const [row] = await db.select({ id: follows.id }).from(follows)
      .where(and(eq(follows.followerId, viewer.id), eq(follows.followingId, userId)));
    return { isFollowing: !!row };
  } catch {
    return { isFollowing: false };
  }
}
