"use client";
import { ExternalLink, MapPin } from "lucide-react";
import { regionLabel, shopMapUrl } from "@/lib/places";
import { formatTaste, tasteAxes } from "@/lib/taste";
import type { Post } from "@/types/post";
import React from "react";
import ImageGallery from "@/components/posts/ImageGallery";
import dynamic from "next/dynamic";
import ShareSheet from "./ShareSheet";
import LikeButton from "./LikeButton";
import styles from "./PostLocation.module.scss";

const MapView = dynamic(() => import("./MapView"), { ssr: false });

type PostDetailClientProps = {
  post: Post;
  likeCount: number;
  initialLiked: boolean;
  editable: boolean;
};

export default function PostDetailClient({
  post,
  likeCount, initialLiked, editable,
}: PostDetailClientProps) {
  return (
    <div className={styles.detail}>
      <h2 style={{ fontSize: "1.5rem", fontWeight: "bold", marginBottom: 6 }}>
        {post.title}
      </h2>
      <div style={{ marginBottom: 8, color: "#666" }}>
        {post.category === "SWEET" ? "スイーツ" : "ドリンク"}
      </div>
      {post.images.length > 0 && (
        <div className={styles.photo}>
          <ImageGallery postId={post.id} dotsBelow images={post.images} alt={post.title} width={800} height={800} className={styles.image} />
        </div>
      )}
      <ul aria-label="味指数" style={{ display: "flex", flexWrap: "wrap", gap: 12, listStyle: "none" }}>
        {tasteAxes.map(({ key, label }) => (
          <li key={key}>{label} {formatTaste(post[key])}</li>
        ))}
      </ul>
      <div style={{ margin: "12px 0" }}>
        コメント:{" "}
        {post.comment
          ? post.comment.split("\n").map((line, index) => (
              <span key={index}>
                {line}
                {index < post.comment!.split("\n").length - 1 && <br />}
              </span>
            ))
          : "（なし）"}
      </div>
      <PostLocation shop={post.shop} />
      <div style={{ margin: "12px 0", color: "#50594a" }}>
        投稿者: {post.user?.name || "匿名ユーザー"}
      </div>
      {editable && <div style={{ marginTop: 24 }}>
        <a
          href={`/post/${post.id}/edit`}
          style={{ color: "#285827", marginRight: 16 }}
        >
          編集
        </a>
      </div>}
      <div style={{ marginTop: 16, marginBottom: 8, display: "flex", alignItems: "center", gap: 20 }}>
        <LikeButton postId={post.id} likeCount={likeCount} initialLiked={initialLiked} />
        <ShareSheet title={post.title} id={post.id} />
      </div>
    </div>
  );
}

function PostLocation({ shop }: { shop: Post["shop"] }) {
  if (!shop) return null;
  const { lat, lng } = shop;
  const hasCoordinates = lat !== null && lng !== null;
  const region = regionLabel(shop);
  return (
    <section className={styles.location} aria-label="店舗の場所">
      <div className={styles.shop}>
        <MapPin size={21} aria-hidden="true" />
        <div>
          <h3>{shop.name}</h3>
          {(shop.address || region) && <p>{shop.address || region}</p>}
        </div>
      </div>
      {hasCoordinates && <MapView lat={lat} lng={lng} shop={shop.name} />}
      <a className={styles.mapLink} href={shopMapUrl(shop)} target="_blank" rel="noreferrer">
        {hasCoordinates ? "Google マップで開く" : "Google マップで店舗を探す"}
        <ExternalLink size={16} aria-hidden="true" />
      </a>
      {shop.geoapifyId && <p className={styles.attribution}>
        <a href="https://www.geoapify.com/">Geoapify</a>{" · "}
        <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>
      </p>}
    </section>
  );
}
