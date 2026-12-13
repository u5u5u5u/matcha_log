import { getServerUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import PostForm from "@/components/post/new/PostForm";
import styles from "./page.module.scss";

export default async function PostNewPage() {
  const user = await getServerUser();
  if (!user) redirect("/login");
  return (
    <div className={styles.container}>
      <PostForm key={user.id} accountId={user.id} />
    </div>
  );
}
