"use client";

import Image from "next/image";
import Link from "next/link";
import { useLayoutEffect, useState, useRef } from "react";
import HeicImage from "../../util/HeicImage";
import { isHeicUrl } from "@/lib/storageUrl";
import styles from "./index.module.scss";

// Retain only recently viewed photos across client-side feed/detail navigation.
const selectedPhotos = new Map<string, string>();

interface ImageGalleryProps {
  postId?: string;
  linkToPost?: boolean;
  onOpenPost?: () => void;
  dotsBelow?: boolean;
  images: Array<{ url: string }>;
  alt?: string;
  width?: number;
  height?: number;
  className?: string;
}

const ImageGallery = ({
  postId, linkToPost, onOpenPost,
  dotsBelow,
  images,
  alt = "投稿写真",
  width = 80,
  height = 80,
  className,
}: ImageGalleryProps) => {
  const [selected, setSelected] = useState<string>();
  const currentIndex = Math.max(0, images.findIndex(image => image.url === selected));
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const start = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);

  useLayoutEffect(() => {
    if (postId) setSelected(selectedPhotos.get(postId));
  }, [postId]);

  function select(index: number) {
    const url = images[index].url;
    setSelected(url);
    if (postId) {
      selectedPhotos.delete(postId);
      selectedPhotos.set(postId, url);
      if (selectedPhotos.size > 100) selectedPhotos.delete(selectedPhotos.keys().next().value!);
    }
  }

  const url = images[currentIndex]?.url;
  const picture = !url || failed[url] ? (
    <Image src="/no-image.svg" alt={url ? "写真を読み込めませんでした" : "写真なし"}
      width={width} height={height} className={className} />
  ) : (
    <Photo key={url} src={url} alt={images.length > 1 ? `${alt} ${currentIndex + 1}枚目` : alt}
      width={width} height={height} className={className}
      onError={() => setFailed(prev => ({ ...prev, [url]: true }))} />
  );

  const content = linkToPost && postId && url ? (
    <Link className={styles.photoLink} href={`/post/${postId}`} aria-label={`${alt}から詳細を開く`}
      draggable={false} onNavigate={onOpenPost}
      onClick={event => {
        if (event.detail !== 0 && dragged.current) event.preventDefault();
      }}>
      {picture}
    </Link>
  ) : picture;

  if (images.length < 2) return content;

  return (
    <div className={styles.imageGallery} data-dots-below={dotsBelow}>
      <div className={styles.imageContainer}
        onPointerDown={event => {
          if (!event.isPrimary || event.button !== 0) return;
          start.current = { x: event.clientX, y: event.clientY };
          dragged.current = false;
          if (event.target instanceof Element) event.target.setPointerCapture(event.pointerId);
        }}
        onPointerCancel={() => { start.current = null; }}
        onPointerUp={event => {
          if (!start.current || !event.isPrimary) return;
          const dx = start.current.x - event.clientX;
          const dy = start.current.y - event.clientY;
          start.current = null;
          dragged.current = Math.hypot(dx, dy) > 10;
          if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
            select((currentIndex + (dx > 0 ? 1 : -1) + images.length) % images.length);
          }
        }}>
        {content}
      </div>

      {/* Dots indicator */}
      <div className={styles.dotsContainer}>
        {images.map((_, index) => (
          <button
            key={index}
            type="button"
            aria-pressed={index === currentIndex}
            className={`${styles.dot} ${
              index === currentIndex ? styles.active : ""
            }`}
            onClick={event => { event.stopPropagation(); select(index); }}
            aria-label={`画像 ${index + 1}に移動`}
          />
        ))}
      </div>
    </div>
  );
};

export default ImageGallery;

type PhotoProps = {
  src: string;
  alt: string;
  width: number;
  height: number;
  className?: string;
  onError?: () => void;
};

export function Photo({ onError, ...props }: PhotoProps) {
  const [ready, setReady] = useState(false);
  const Picture = isHeicUrl(props.src) ? HeicImage : Image;
  return (
    <span className={styles.frame} aria-busy={!ready}>
      <Picture {...props} onLoad={() => setReady(true)} onError={() => {
        setReady(true);
        onError?.();
      }} />
    </span>
  );
}
