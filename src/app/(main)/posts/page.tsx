import { getPosts } from "@/app/actions/posts";
import PostListClient from "@/components/posts/PostListClient";

export const dynamic = "force-dynamic";

export default async function PostListPage() {
  const result = await getPosts();
  return <PostListClient result={result} />;
}
