"use client";

import { getPosts } from "@/app/actions/posts";
import PostCard from "@/components/posts/PostCard";
import { useRouter } from "next/navigation";
import type { PostPage } from "@/types/post";
import PostPageFooter from "../PostPageFooter";
import { usePostPages } from "../usePostPages";
import styles from "./index.module.scss";

export default function PostListClient({ result }: { result: Awaited<ReturnType<typeof getPosts>> }) {
  if (!("posts" in result)) {
    return (
      <div className={styles.errorContainer}>
        <div className={styles.errorText}>エラーが発生しました: {result.error}</div>
      </div>
    );
  }
  return <PostFeed key={result.myId} firstPage={result} myId={result.myId} />;
}

function PostFeed({ firstPage, myId }: { firstPage: PostPage; myId: string | null }) {
  const router = useRouter();
  const pages = usePostPages(firstPage, getPosts, `posts:${myId ?? ""}`);
  if (pages.posts.length === 0 && !pages.hasMore) {
    return (
      <div className={styles.noDataContainer}>
        <div className={styles.noDataText}>投稿がありません。</div>
      </div>
    );
  }
  return (
    <div className={styles.postList}>
      {pages.posts.map(post => (
        <PostCard
          key={post.id}
          post={post}
          myId={myId ?? undefined}
          onOpenPost={pages.rememberPosition}
          onUpdate={router.refresh}
          onDelete={() => {
            pages.removePost(post.id);
            router.refresh();
          }}
        />
      ))}
      <PostPageFooter
        hasMore={pages.hasMore}
        status={pages.status}
        restoring={pages.restoring}
        loadMore={pages.loadMore}
      />
    </div>
  );
}
