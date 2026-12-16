"use client";

import { Heart } from "lucide-react";
import { useState } from "react";
import styles from "./index.module.scss";
import { likePost, unlikePost } from "@/app/actions/posts";

export default function LikeButtonInline({
  postId,
  initialLiked,
  initialLikeCount,
  onUpdate,
}: {
  postId: string;
  initialLiked: boolean;
  initialLikeCount: number;
  onUpdate?: () => void;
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
      // いいね状態が変更されたらリスト更新
      if (onUpdate) {
        onUpdate();
      }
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
      className={liked ? styles.likeButton : styles.unlikeButton}
    >
      <Heart size={20} />
      {likeCount}
    </button>
  );
}
