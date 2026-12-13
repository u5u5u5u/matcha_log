import { asc, eq, sql } from "drizzle-orm";
import type { AppDatabase } from "@/lib/db";
import { follows, titles, users } from "@/lib/db/schema";

const summary = { id: users.id, name: users.name, iconUrl: users.iconUrl };

export async function readProfile(db: AppDatabase, userId: string) {
  const [[profile], followingList, followerList] = await db.batch([
    db.select({
      ...summary, activeTitleId: users.activeTitleId,
      titleName: sql<string | null>`${titles.name}`.as("title_name"),
    })
      .from(users).leftJoin(titles, eq(users.activeTitleId, titles.id)).where(eq(users.id, userId)),
    db.select(summary).from(follows).innerJoin(users, eq(users.id, follows.followingId))
      .where(eq(follows.followerId, userId)).orderBy(asc(follows.createdAt), follows.id),
    db.select(summary).from(follows).innerJoin(users, eq(users.id, follows.followerId))
      .where(eq(follows.followingId, userId)).orderBy(asc(follows.createdAt), follows.id),
  ]);
  if (!profile) return null;
  const { activeTitleId, titleName, ...publicFields } = profile;
  const activeTitle = activeTitleId !== null && titleName !== null ? { id: activeTitleId, name: titleName } : null;
  return { profile: { ...publicFields, activeTitle }, followingList, followerList };
}
