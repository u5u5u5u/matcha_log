"use client";

import type { getPosts } from "@/app/actions/posts";
import PostCard from "@/components/posts/PostCard";
import { useRouter } from "next/navigation";
import styles from "./index.module.scss";

export default function PostListClient({ result }: { result: Awaited<ReturnType<typeof getPosts>> }) {
  const router = useRouter();
  if (!result.posts) {
    return (
      <div className={styles.errorContainer}>
        <div className={styles.errorText}>エラーが発生しました: {result.error}</div>
      </div>
    );
  }
  if (result.posts.length === 0) {
    return (
      <div className={styles.noDataContainer}>
        <div className={styles.noDataText}>投稿がありません。</div>
      </div>
    );
  }
  return (
    <div className={styles.postList}>
      {result.posts.map(post => (
        <PostCard key={post.id} post={post} myId={result.myId ?? undefined} onUpdate={router.refresh} />
      ))}
    </div>
  );
}
