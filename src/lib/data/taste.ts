import { sql } from "drizzle-orm";
import type { AnySQLiteColumn } from "drizzle-orm/sqlite-core";
import { posts } from "@/lib/db/schema";

function confirmedRating(rating: AnySQLiteColumn, original: AnySQLiteColumn) {
  return sql<number | null>`CASE
    WHEN ${rating} BETWEEN 1 AND 5 THEN ${rating}
    WHEN ${rating} IS NULL AND ${original} BETWEEN 6 AND 10 THEN (${original} + 1) / 2
  END`;
}

function unresolvedRating(rating: AnySQLiteColumn, original: AnySQLiteColumn) {
  return sql<number | null>`CASE
    WHEN ${rating} IS NULL AND ${original} NOT BETWEEN 6 AND 10 THEN ${original}
  END`;
}

export const postRatings = {
  bitterness: confirmedRating(posts.bitternessRating, posts.bitterness),
  richness: confirmedRating(posts.richnessRating, posts.richness),
  sweetness: confirmedRating(posts.sweetnessRating, posts.sweetness),
};

export const legacyPostRatings = {
  bitterness: unresolvedRating(posts.bitternessRating, posts.bitterness),
  richness: unresolvedRating(posts.richnessRating, posts.richness),
  sweetness: unresolvedRating(posts.sweetnessRating, posts.sweetness),
};
