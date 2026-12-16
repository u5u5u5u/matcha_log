"use client";
import { useState } from "react";
import { likePost, unlikePost } from "@/app/actions/posts";

export default function LikeButton({
  postId,
  likeCount: initialLikeCount,
  initialLiked,
}: {
  initialLiked: boolean;
  postId: string;
  likeCount: number;
}) {
  const [liked, setLiked] = useState(initialLiked);
  const [likeCount, setLikeCount] = useState(initialLikeCount);
  const [loading, setLoading] = useState(false);

  async function handleLike() {
    if (loading) return;
    setLoading(true);
    const result = liked ? await unlikePost(postId) : await likePost(postId);
    if (result.ok && result.likeCount !== undefined) {
      setLiked(!liked);
      setLikeCount(result.likeCount);
    }
    setLoading(false);
  }

  return (
    <button
      type="button"
      aria-pressed={liked}
      aria-label={`いいね ${likeCount}件`}
      onClick={handleLike}
      disabled={loading}
      style={{
        color: liked ? "#a70f35" : "#424d36",
        minWidth: 44, minHeight: 44, justifyContent: "center",
        fontWeight: "bold",
        fontSize: "1.1rem",
        background: "none",
        border: "none",
        cursor: "pointer",
        display: "flex",
        alignItems: "center",
        gap: 4,
      }}
    >
      <span style={{ fontSize: "1.3em" }}>{liked ? "♥" : "♡"}</span> {likeCount}
    </button>
  );
}
