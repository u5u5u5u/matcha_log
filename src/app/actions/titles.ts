"use server";

import { and, eq, exists } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { readTitles } from "@/lib/data/titles";
import { users, userTitles } from "@/lib/db/schema";

export async function getTitles() {
  try {
    const user = await getCurrentUser();
    if (!user) return { error: "Unauthorized" };
    const db = await getDb();
    return await readTitles(db, user.id);
  } catch {
    return { error: "Internal server error" };
  }
}

export async function setActiveTitle(titleId: string | null) {
  try {
    const user = await getCurrentUser();
    if (!user) return { error: "Unauthorized" };
    if (titleId !== null && (typeof titleId !== "string" || titleId.length > 128)) {
      return { error: "Invalid title" };
    }
    const db = await getDb();
    const unlocked = titleId === null ? undefined : exists(
      db.select({ id: userTitles.id }).from(userTitles)
        .where(and(eq(userTitles.userId, user.id), eq(userTitles.titleId, titleId))),
    );
    const result = await db.update(users).set({ activeTitleId: titleId })
      .where(and(eq(users.id, user.id), unlocked)).returning({ id: users.id });
    if (result.length === 0) return { error: titleId === null ? "User not found" : "Title not unlocked" };

    revalidatePath("/me");
    revalidatePath("/titles");
    return { success: true, message: titleId === null ? "Title deactivated" : "Title activated" };
  } catch {
    return { error: "Internal server error" };
  }
}
