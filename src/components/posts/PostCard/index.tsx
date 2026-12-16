import LikeButtonInlineWrapper from "@/components/post/LikeButtonInlineWrapper";
import CategoryTag from "@/components/posts/CategoryTag";
import Comment from "@/components/posts/Comment";
import ImageGallery from "@/components/posts/ImageGallery";
import MeetBallsMenu from "@/components/posts/MeetBallsMenu";
import { formatTaste, tasteAxes } from "@/lib/taste";
import type { Post } from "@/types/post";
import Image from "next/image";
import Link from "next/link";
import type { CSSProperties } from "react";
import styles from "./index.module.scss";

interface PostCardProps {
  post: Post;
  myId?: string;
  onOpenPost?: () => void;
  onUpdate?: () => void;
  onDelete?: () => void;
}

const PostCard = ({ post, myId, onOpenPost, onUpdate, onDelete }: PostCardProps) => {
  return (
    <>
      <article aria-label={post.title} className={styles.postCard}>
        <div className={styles.cardHeader}>
          {post.user && (
            <>
              <Link href={`/user/${post.user.id}`}>
                <Image
                  src={post.user.iconUrl || "/file.svg"}
                  alt={`${post.user.name}のアイコン`}
                  width={24}
                  height={24}
                  className={styles.userIcon}
                />
                {post.user.name}
              </Link>
              {post.user.id === myId && (
                <MeetBallsMenu postId={post.id} onUpdate={onDelete ?? onUpdate} />
              )}
            </>
          )}
        </div>
        <div className={styles.imageWrapper}>
          <ImageGallery
            images={post.images}
            alt={`${post.title}の写真`}
            postId={post.id}
            linkToPost
            onOpenPost={onOpenPost}
            width={300}
            height={300}
            className={styles.postCardImage}
          />
        </div>
        <div className={styles.postCardContent}>
          <div className={styles.postCardTitle}>
            <Link href={`/post/${post.id}`} className={styles.postCardName} onNavigate={onOpenPost}>
              {post.title}
            </Link>
            <CategoryTag category={post.category} />
            <div className={styles.postCardLikeButton}>
              <LikeButtonInlineWrapper
                postId={post.id}
                initialLiked={post.likedByViewer}
                initialLikeCount={post.likeCount}
                onUpdate={onUpdate}
              />
            </div>
          </div>
          <div className={styles.postCardShop}>
            店舗：{post.shop?.name || "未登録"}
          </div>
          <div className={styles.postCardScores}>
            {tasteAxes.map(({ key, label }) => (
              <p key={key}>
                {label}
                <span
                  className={styles.scoreBadge}
                  style={{ "--score-level": post[key] ?? 1 } as CSSProperties}
                >
                  {formatTaste(post[key])}
                </span>
              </p>
            ))}
          </div>
          {post.comment && <Comment comment={post.comment} />}
        </div>
      </article>
    </>
  );
};

export default PostCard;
