import { desc, sql } from "drizzle-orm";
import { check, index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

// SQLite defaults work for both Drizzle writes and statement-level INSERT ... SELECT.
export const newUuid = sql<string>`lower(
  hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) ||
  '-' || substr('89ab', 1 + (random() & 3), 1) || substr(hex(randomblob(2)), 2) ||
  '-' || hex(randomblob(6))
)`;
export const utcNow = sql<string>`strftime('%Y-%m-%dT%H:%M:%f000Z','now')`;
const id = () => text("id").primaryKey().notNull().default(newUuid);
const timestamp = (name: string) => text(name).notNull().default(utcNow);

const titleTypes = ["POST_COUNT", "TASTE_BITTER", "TASTE_RICH", "TASTE_SWEET", "TASTE_BALANCE"] as const;
const rarities = ["COMMON", "RARE", "EPIC", "LEGENDARY"] as const;

export const shops = sqliteTable("shops", {
  id: id(),
  name: text("name").notNull(),
  nameSearch: text("name_search").notNull(),
  address: text("address"),
  lat: real("lat"),
  lng: real("lng"),
  prefecture: text("prefecture"),
  municipality: text("municipality"),
  geoapifyId: text("geoapify_id"),
}, t => [
  index("idx_shops_name").on(t.name),
  index("idx_shops_region").on(t.prefecture, t.municipality),
  uniqueIndex("uq_shops_geoapify_id").on(t.geoapifyId),
]);

export const titles = sqliteTable("titles", {
  id: id(),
  name: text("name").notNull().unique(),
  description: text("description"),
  type: text("type", { enum: titleTypes }).notNull(),
  condition: text("condition", { mode: "json" }).$type<unknown>().notNull(),
  rarity: text("rarity", { enum: rarities }).notNull().default("COMMON"),
  createdAt: timestamp("created_at"),
}, t => [
  check("title_type", sql`${t.type} IN ('POST_COUNT','TASTE_BITTER','TASTE_RICH','TASTE_SWEET','TASTE_BALANCE')`),
  check("title_rarity", sql`${t.rarity} IN ('COMMON','RARE','EPIC','LEGENDARY')`),
  check("title_condition_json", sql`json_valid(${t.condition})`),
]);

export const users = sqliteTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  name: text("name"),
  iconUrl: text("icon_url"),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
  activeTitleId: text("active_title_id").references(() => titles.id, { onDelete: "set null" }),
}, t => [index("idx_users_active_title").on(t.activeTitleId)]);

export const posts = sqliteTable("posts", {
  id: id(),
  title: text("title").notNull(),
  titleSearch: text("title_search").notNull(),
  category: text("category", { enum: ["SWEET", "DRINK"] }).notNull(),
  comment: text("comment"),
  bitterness: integer("bitterness").notNull(),
  richness: integer("richness").notNull(),
  sweetness: integer("sweetness").notNull(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  shopId: text("shop_id").references(() => shops.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
  bitternessRating: integer("bitterness_rating"),
  richnessRating: integer("richness_rating"),
  sweetnessRating: integer("sweetness_rating"),
}, t => [
  check("post_category", sql`${t.category} IN ('SWEET','DRINK')`),
  check("post_ratings_integer", sql`typeof(${t.bitterness}) = 'integer' AND typeof(${t.richness}) = 'integer' AND typeof(${t.sweetness}) = 'integer'`),
  index("idx_posts_user_created").on(t.userId, desc(t.createdAt), t.id),
  index("idx_posts_created").on(desc(t.createdAt), t.id),
  index("idx_posts_shop").on(t.shopId),
]);

export const images = sqliteTable("images", {
  id: id(),
  url: text("url").notNull(),
  postId: text("post_id").notNull().references(() => posts.id, { onDelete: "cascade" }),
}, t => [index("idx_images_post").on(t.postId)]);

export const follows = sqliteTable("follows", {
  id: id(),
  followerId: text("follower_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  followingId: text("following_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at"),
}, t => [
  uniqueIndex("uq_follows_pair").on(t.followerId, t.followingId),
  index("idx_follows_following").on(t.followingId),
]);

export const likes = sqliteTable("likes", {
  id: id(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  postId: text("post_id").notNull().references(() => posts.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at"),
}, t => [
  uniqueIndex("uq_likes_pair").on(t.userId, t.postId),
  index("idx_likes_post").on(t.postId),
]);

export const userTitles = sqliteTable("user_titles", {
  id: id(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  titleId: text("title_id").notNull().references(() => titles.id, { onDelete: "cascade" }),
  unlockedAt: timestamp("unlocked_at"),
}, t => [
  uniqueIndex("uq_user_titles_pair").on(t.userId, t.titleId),
  index("idx_user_titles_title").on(t.titleId),
]);
