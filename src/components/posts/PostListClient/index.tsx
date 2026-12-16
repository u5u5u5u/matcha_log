"use client";

import { getPosts } from "@/app/actions/posts";
import PostCard from "@/components/posts/PostCard";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { PostPage } from "@/types/post";
import PostPageFooter from "../PostPageFooter";
import { usePostPages } from "../usePostPages";
import styles from "./index.module.scss";

export default function PostListClient({ result, following }: { following: boolean; result: Awaited<ReturnType<typeof getPosts>> }) {
  if (!("posts" in result)) {
    return (
      <div className={styles.errorContainer}>
        <div className={styles.errorText}>エラーが発生しました: {result.error}</div>
      </div>
    );
  }
  return <PostFeed key={String(following) + result.myId} following={following} firstPage={result} myId={result.myId} />;
}

function PostFeed({ firstPage, myId, following }: { following: boolean; firstPage: PostPage; myId: string | null }) {
  const router = useRouter();
  const pages = usePostPages(firstPage, cursor => getPosts(cursor, following), `posts:${following}:${myId ?? ""}`);
  if (pages.posts.length === 0 && !pages.hasMore) {
    return (
      <div className={styles.noDataContainer}>
        <div className={styles.noDataText}>
          {following ? myId ? <>
            <p>フォロー中の人の投稿はまだありません。</p>
            <Link href="/posts">すべての投稿を見る</Link>
          </> : <>
            <p>ログインすると、フォロー中の人の投稿を見られます。</p>
            <Link href="/login">ログイン</Link>
          </> : "投稿がありません。"}
        </div>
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
