// Prisma から移行。Enum 型を再定義
export type Category = "SWEET" | "DRINK";
export type TitleType =
  | "POST_COUNT"
  | "TASTE_BITTER"
  | "TASTE_RICH"
  | "TASTE_SWEET"
  | "TASTE_BALANCE";
export type TitleRarity = "COMMON" | "RARE" | "EPIC" | "LEGENDARY";

export type Post = Awaited<ReturnType<typeof import("@/lib/data/posts").readPosts>>[number];

export type PostCursor = Pick<Post, "createdAt" | "id">;
export type PostPage = { posts: Post[]; nextCursor: PostCursor | null };
