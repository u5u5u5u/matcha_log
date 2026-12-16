"use client";

import LogoutButton from "@/components/util/LogoutButton";
import { Button } from "@/components/util/button";
import { ArrowLeft, LogIn } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import styles from "./index.module.scss";

export default function Header() {
  const pathname = usePathname();
  const router = useRouter();
  const { user } = useAuth();
  // 投稿一覧ページでは戻るボタン非表示
  const isPostList = pathname === "/posts";

  return (
    <header className={styles.header}>
      <div className={styles.headerNav}>
        {!isPostList && (
          <button
            onClick={() => router.back()}
            aria-label="戻る"
            className={styles.headerBack}
          >
            <ArrowLeft size={24} strokeWidth={3} />
          </button>
        )}
        <div className={styles.headerLogo}>
          {isPostList ? <FeedTabs /> : <Link href="/">
            <Image
              src="/matchalog.svg"
              alt="MatchaLog"
              width={150}
              height={50}
              priority
            />
          </Link>}
        </div>
        {user ? (
          <div className={styles.headerLogout}>
            <LogoutButton />
          </div>
        ) : (
          <div className={styles.headerLogout}>
            <Link href="/login">
              <Button type="button" variant="ghost">
                <LogIn size={24} strokeWidth={3} />
              </Button>
            </Link>
          </div>
        )}
      </div>
    </header>
  );
}

function FeedTabs() {
  const following = useSearchParams().get("feed") === "following";
  return (
    <nav aria-label="投稿の切り替え" className={styles.tabs} data-following={following}>
      <Link href="/posts" aria-current={!following ? "page" : undefined}>すべて</Link>
      <Link href="/posts?feed=following" aria-current={following ? "page" : undefined}>フォロー中</Link>
    </nav>
  );
}
