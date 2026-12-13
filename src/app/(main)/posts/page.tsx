import { getPosts } from "@/app/actions/posts";
import PostListClient from "@/components/posts/PostListClient";
import Link from "next/link";
import { Search } from "lucide-react";
import styles from "./page.module.scss";

export const dynamic = "force-dynamic";

export default async function PostListPage() {
  const result = await getPosts();
  return (
    <>
      <div className={styles.heading}>
        <h1>抹茶の投稿</h1>
        <Link href="/search" className={styles.search}>
          <Search size={18} aria-hidden="true" />
          抹茶を探す
        </Link>
      </div>
      <PostListClient result={result} />
    </>
  );
}
