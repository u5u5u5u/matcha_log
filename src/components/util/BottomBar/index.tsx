"use client";
import Link from "next/link";
import { useAuth } from "@/components/AuthProvider";
import { useRouter, usePathname } from "next/navigation";
import styles from "./index.module.scss";
import { House, Leaf, CircleUser, Search } from "lucide-react";

export default function BottomBar() {
  const { user } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  const handleProtectedNavigation = (path: string) => {
    if (!user) {
      router.push("/login");
    } else {
      router.push(path);
    }
  };

  const isActivePage = (path: string) => {
    if (path === "/posts") {
      return pathname === "/" || pathname === "/posts";
    }
    if (path === "/post/new") {
      return pathname === "/post/new";
    }
    if (path === "/me") {
      return pathname === "/me" || pathname.startsWith("/me/");
    }
    if (path === "/search") {
      return pathname === "/search";
    }
    return false;
  };

  return (
    <footer className={styles.bottomBar}>
      <nav aria-label="メインメニュー" className={styles.bottomNav}>
        <Link
          href="/posts"
          aria-current={isActivePage("/posts") ? "page" : undefined}
          className={`${styles.bottomNavLink} ${
            isActivePage("/posts") ? styles.active : styles.inactive
          }`}
        >
          <House size={24} aria-hidden="true" />
          ホーム
        </Link>
        <button
          type="button"
          aria-current={isActivePage("/post/new") ? "page" : undefined}
          onClick={() =>
            handleProtectedNavigation("/post/new?openImagePicker=1")
          }
          className={`${styles.bottomNavLink} ${
            isActivePage("/post/new") ? styles.active : styles.inactive
          }`}
        >
          <Leaf size={24} aria-hidden="true" />
          投稿
        </button>
        <Link
          href="/search"
          aria-current={isActivePage("/search") ? "page" : undefined}
          className={`${styles.bottomNavLink} ${
            isActivePage("/search") ? styles.active : styles.inactive
          }`}
        >
          <Search size={24} aria-hidden="true" />
          探す
        </Link>
        <button
          type="button"
          aria-current={isActivePage("/me") ? "page" : undefined}
          onClick={() => handleProtectedNavigation("/me")}
          className={`${styles.bottomNavLink} ${
            isActivePage("/me") ? styles.active : styles.inactive
          }`}
        >
          <CircleUser size={24} aria-hidden="true" />
          マイページ
        </button>
      </nav>
    </footer>
  );
}
