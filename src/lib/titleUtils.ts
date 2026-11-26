import { sql } from "drizzle-orm";
import type { AppDatabase } from "./db";
import { newUuid, posts, titles, userTitles, utcNow } from "./db/schema";

// Run after the post INSERT in the same D1 batch. Totals include the new post.
// Source rules do not award TASTE_BALANCE. Existing awards survive edits and deletes.
export function awardUserTitles(db: AppDatabase, userId: string) {
  return db.insert(userTitles).select(sql`
    SELECT ${newUuid}, ${userId}, ${titles.id}, ${utcNow}
    FROM ${titles}
    CROSS JOIN (
      SELECT count(*) AS post_count,
             coalesce(sum(bitterness), 0) AS bitter,
             coalesce(sum(richness), 0) AS rich,
             coalesce(sum(sweetness), 0) AS sweet
      FROM ${posts}
      WHERE ${posts.userId} = ${userId}
    ) AS totals
    WHERE CASE ${titles.type}
      WHEN 'POST_COUNT' THEN totals.post_count >= json_extract(${titles.condition}, '$.minPosts')
      WHEN 'TASTE_BITTER' THEN totals.bitter >= json_extract(${titles.condition}, '$.minTotal')
      WHEN 'TASTE_RICH' THEN totals.rich >= json_extract(${titles.condition}, '$.minTotal')
      WHEN 'TASTE_SWEET' THEN totals.sweet >= json_extract(${titles.condition}, '$.minTotal')
      ELSE 0
    END
  `).onConflictDoNothing({ target: [userTitles.userId, userTitles.titleId] });
}
