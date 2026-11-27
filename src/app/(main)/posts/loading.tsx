import Loading from "@/components/util/Loading";
import styles from "@/components/posts/PostListClient/index.module.scss";

export default function LoadingPosts() {
  return (
    <div className={styles.loadingContainer}>
      <Loading />
      <div className={styles.loadingText}>読み込み中...</div>
    </div>
  );
}
