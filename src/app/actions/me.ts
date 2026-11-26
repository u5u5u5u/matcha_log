"use server";

import { eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { readPosts } from "@/lib/data/posts";
import { readProfile } from "@/lib/data/profiles";
import { getDb } from "@/lib/db";
import { likes, posts, users } from "@/lib/db/schema";
import { assertAttachableMedia, releaseRemovedMedia } from "@/lib/media";

export async function getMyProfile() {
  try {
    const viewer = await getCurrentUser();
    if (!viewer) return { error: "認証が必要です" } as const;
    const db = await getDb();
    const [social, [contact], ownPosts, likedPosts] = await Promise.all([
      readProfile(db, viewer.id),
      db.select({ email: users.email }).from(users).where(eq(users.id, viewer.id)),
      readPosts(db, { where: eq(posts.userId, viewer.id) }),
      readPosts(db, { where: inArray(posts.id, db.select({ id: likes.postId }).from(likes).where(eq(likes.userId, viewer.id))) }),
    ]);
    if (!social || !contact) return { error: "ユーザーが見つかりません" } as const;
    return {
      user: {
        name: social.profile.name ?? "", email: contact.email, iconUrl: social.profile.iconUrl ?? undefined,
        activeTitle: social.profile.activeTitle, followingList: social.followingList, followerList: social.followerList,
      },
      posts: ownPosts, likedPosts,
    };
  } catch {
    return { error: "データの取得に失敗しました" } as const;
  }
}

export type MyProfileResult = Awaited<ReturnType<typeof getMyProfile>>;

const profileInput = z.object({ name: z.string().min(1).refine(v => !!v.trim()), email: z.string().email(), iconUrl: z.string().optional() });

export async function updateProfile(name: string, email: string, iconUrl?: string) {
  try {
    const viewer = await getCurrentUser();
    if (!viewer) return { error: "認証が必要です" };
    if (!profileInput.safeParse({ name, email, iconUrl }).success) return { error: "名前とメールアドレスを確認してください" };
    const db = await getDb();
    const [current] = await db.select({ iconUrl: users.iconUrl }).from(users).where(eq(users.id, viewer.id));
    if (!current) return { error: "ユーザーが見つかりません" };
    const previous = current.iconUrl ? [current.iconUrl] : [];
    const next = iconUrl ? [iconUrl] : [];
    await assertAttachableMedia(viewer.id, "icon", next, previous);
    // This editable contact field was distinct from the account's login address on the source.
    await db.update(users).set({ name, email, iconUrl: iconUrl || null }).where(eq(users.id, viewer.id));
    await releaseRemovedMedia(previous, next);
    revalidatePath("/me");
    revalidatePath(`/user/${viewer.id}`);
    return { ok: true };
  } catch {
    return { error: "プロフィール更新に失敗しました" };
  }
}
