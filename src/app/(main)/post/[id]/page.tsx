export const dynamic = "force-dynamic";

import { getDb } from "@/lib/db";
import { eq } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { readPosts } from "@/lib/data/posts";
import { posts } from "@/lib/db/schema";
import { notFound } from "next/navigation";
import { cache } from "react";
import type { Metadata } from "next";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import PostDetailClient from "@/components/post/id/PostDetailClient";

type Props = { params: Promise<{ id: string }> };

const detail = cache(async (id: string) => {
  const db = await getDb();
  const viewer = await getCurrentUser();
  const [post] = await readPosts(db, { where: eq(posts.id, id), viewerId: viewer?.id });
  if (!post) notFound();
  return { post, editable: post.userId === viewer?.id };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { post } = await detail((await params).id);
  const { env } = await getCloudflareContext({ async: true });
  const url = new URL("/post/" + encodeURIComponent(post.id), env.BETTER_AUTH_URL);
  const images = post.images.length ? [new URL(post.images[0].url, url).href] : [];
  const title = post.title + " | まちゃろぐ";
  return {
    title,
    openGraph: { type: "article", title, url, images, siteName: "まちゃろぐ" },
    twitter: { card: images.length ? "summary_large_image" : "summary", title, images },
  };
}

export default async function PostDetailPage({ params }: Props) {
  const { post, editable } = await detail((await params).id);
  return <PostDetailClient post={post} likeCount={post.likeCount}
    initialLiked={post.likedByViewer} editable={editable} />;
}
