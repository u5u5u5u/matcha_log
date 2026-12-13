import { getPostById } from "@/app/actions/posts";
import PostEditForm from "@/components/post/edit/PostEditForm";
import { getServerUser } from "@/lib/auth";
import { notFound, redirect } from "next/navigation";
import styles from "./page.module.scss";

export default async function PostEditPage({ params }: { params: Promise<{ id: string }> }) {
  const currentUser = await getServerUser();
  if (!currentUser) redirect("/login");
  const { id } = await params;
  const { post } = await getPostById(id);
  if (!post || post.userId !== currentUser.id) notFound();

  return (
    <div className={styles.container}>
      <PostEditForm postId={id} initialPost={post} />
    </div>
  );
}
