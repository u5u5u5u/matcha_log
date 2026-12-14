"use client";

import { useEffect, useRef, useState } from "react";
import type { PageLoadState } from "../usePostPages";
import styles from "./index.module.scss";

export default function PostPageFooter({ hasMore, status, restoring, loadMore }: {
  hasMore: boolean;
  status: PageLoadState;
  restoring: boolean;
  loadMore: () => void;
}) {
  const endRef = useRef<HTMLDivElement>(null);
  const [manual, setManual] = useState(false);

  useEffect(() => {
    if (!hasMore || restoring || status !== "idle" || !endRef.current) return;
    if (typeof IntersectionObserver === "undefined") {
      setManual(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) loadMore();
    }, { rootMargin: "0px 0px 400px 0px" });
    observer.observe(endRef.current);
    return () => observer.disconnect();
  }, [hasMore, loadMore, restoring, status]);

  return (
    <div ref={endRef} className={styles.footer}>
      {status === "loading" && <p role="status">投稿を読み込んでいます…</p>}
      {status === "error" && <p role="status">続きを読み込めませんでした。</p>}
      {hasMore && (status === "error" || (manual && status === "idle")) && (
        <button type="button" onClick={loadMore}>
          {status === "error" ? "再試行" : "続きを表示"}
        </button>
      )}
      {!hasMore && <p>すべての投稿を表示しました。</p>}
    </div>
  );
}
