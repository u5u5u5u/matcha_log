export const dynamic = "force-dynamic";

import { getDb } from "@/lib/db";
import { eq } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { readPosts } from "@/lib/data/posts";
import { posts } from "@/lib/db/schema";
import { notFound } from "next/navigation";
import React from "react";
import PostDetailClient from "@/components/post/id/PostDetailClient";

export default async function PostDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const db = await getDb();
  const viewer = await getCurrentUser();
  const [post] = await readPosts(db, { where: eq(posts.id, id), viewerId: viewer?.id });
  if (!post) return notFound();
  return <PostDetailClient post={post} likeCount={post.likeCount}
    initialLiked={post.likedByViewer} editable={post.userId === viewer?.id} />;
}
