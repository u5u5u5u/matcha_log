import { and, asc, eq, sql } from "drizzle-orm";
import type { AppDatabase } from "@/lib/db";
import { titles, users, userTitles } from "@/lib/db/schema";

type DisplayTitle = Pick<typeof titles.$inferSelect, "id" | "name" | "description" | "type" | "rarity"> & {
  isUnlocked: boolean;
  isActive: boolean;
};

export async function readTitles(db: AppDatabase, userId: string) {
  const [profiles, rows] = await db.batch([
    db.select({ activeTitleId: users.activeTitleId }).from(users).where(eq(users.id, userId)).limit(1),
    db.select({
      id: titles.id, name: titles.name, description: titles.description, type: titles.type,
      rarity: titles.rarity, grantId: sql<string | null>`${userTitles.id}`.as("grant_id"),
    }).from(titles)
      .leftJoin(userTitles, and(eq(userTitles.titleId, titles.id), eq(userTitles.userId, userId)))
      .orderBy(asc(titles.createdAt), asc(titles.id)),
  ]);
  if (!profiles[0]) return { error: "User not found" };

  const titlesByCategory: Record<string, DisplayTitle[]> = {};
  let totalUnlocked = 0;
  let activeTitle: { id: string; name: string } | null = null;
  for (const { grantId, ...title } of rows) {
    const isUnlocked = grantId !== null;
    const isActive = title.id === profiles[0].activeTitleId;
    if (isUnlocked) totalUnlocked++;
    if (isActive) activeTitle = { id: title.id, name: title.name };
    (titlesByCategory[title.type] ??= []).push({ ...title, isUnlocked, isActive });
  }
  return { titlesByCategory, activeTitle, totalUnlocked, totalTitles: rows.length };
}
