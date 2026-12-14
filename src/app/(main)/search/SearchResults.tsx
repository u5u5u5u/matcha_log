"use client";

import HeicImage from "@/components/util/HeicImage";
import PostPageFooter from "@/components/posts/PostPageFooter";
import { usePostPages } from "@/components/posts/usePostPages";
import { regionLabel } from "@/lib/places";
import { isHeicUrl } from "@/lib/storageUrl";
import { formatTaste, tasteAxes } from "@/lib/taste";
import type { PostCursor, PostPage } from "@/types/post";
import Image from "next/image";
import Link from "next/link";
import styles from "./page.module.scss";

export default function SearchResults({
  firstPage, total, activeFilterLabels, loadMoreAction, viewKey,
}: {
  firstPage: PostPage;
  total: number;
  activeFilterLabels: string[];
  loadMoreAction: (cursor: PostCursor) => Promise<PostPage | { error: string }>;
  viewKey: string;
}) {
  const pages = usePostPages(firstPage, loadMoreAction, viewKey);

  return (
    <>
      <div className={styles.resultHeader}>
        <p className={styles.resultCount} role="status">
          検索結果 {total} 件
          {pages.hasMore && `（${pages.posts.length} 件を表示中）`}
        </p>

        {activeFilterLabels.length > 0 && (
          <ul className={styles.filterList}>
            {activeFilterLabels.map(label => <li key={label}>{label}</li>)}
          </ul>
        )}
      </div>

      <div className={styles.results}>
        {pages.posts.length === 0 ? (
          <div className={styles.emptyState}>該当する投稿がありません。</div>
        ) : pages.posts.map(post => {
          const photo = post.images[0];
          const region = post.shop && regionLabel(post.shop);
          const summaryId = `result-${post.id}`;
          return (
            <Link
              key={post.id}
              href={`/post/${post.id}`}
              className={styles.postCard}
              onNavigate={pages.rememberPosition}
              aria-label={post.title}
              aria-describedby={summaryId}
            >
              <div className={styles.postPhoto}>
                {photo && isHeicUrl(photo.url) ? (
                  <HeicImage src={photo.url} alt="" width={320} height={320} className={styles.postImage} />
                ) : photo ? (
                  <Image src={photo.url} alt="" width={320} height={320} className={styles.postImage} />
                ) : (
                  <div className={styles.noImage}>写真なし</div>
                )}
              </div>
              <div className={styles.postInformation}>
                <h2>{post.title}</h2>
                <div id={summaryId}>
                  <p className={styles.postShop}>{post.shop?.name ?? "店舗情報なし"}</p>
                  {region && <p className={styles.postRegion}>{region}</p>}
                  <ul className={styles.postTaste}>
                    {tasteAxes.map(({ key, label }) => (
                      <li key={key}>{label} {formatTaste(post[key])}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </Link>
          );
        })}
      </div>
      {pages.posts.length > 0 && (
        <PostPageFooter
          hasMore={pages.hasMore}
          status={pages.status}
          restoring={pages.restoring}
          loadMore={pages.loadMore}
        />
      )}
    </>
  );
}
