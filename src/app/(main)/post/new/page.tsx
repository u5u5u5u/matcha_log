import { getServerUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import React, { Suspense } from "react";
import PostForm from "@/components/post/new/PostForm";
import styles from "./page.module.scss";

export default async function PostNewPage() {
  if (!await getServerUser()) redirect("/login");
  return (
    <div className={styles.container}>
      <Suspense fallback={null}>
        <PostForm />
      </Suspense>
    </div>
  );
}
