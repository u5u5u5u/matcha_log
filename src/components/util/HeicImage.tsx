"use client";

import { useEffect, useRef, useState } from "react";
import { isHeicUrl } from "@/lib/storageUrl";

interface HeicImageProps {
  src: string;
  alt: string;
  width?: number;
  height?: number;
  className?: string;
  style?: React.CSSProperties;
  onLoad?: () => void;
  onError?: () => void;
}

export default function HeicImage({
  src,
  alt,
  width,
  height,
  className,
  style,
  onLoad,
  onError,
}: HeicImageProps) {
  const [converted, setConverted] = useState<{ source: string; url: string }>();
  const errorHandler = useRef(onError);
  useEffect(() => { errorHandler.current = onError; }, [onError]);
  useEffect(() => {
    if (!isHeicUrl(src)) return;
    const controller = new AbortController();
    let objectUrl: string | undefined;
    async function convert() {
      try {
        const response = await fetch(src, { signal: controller.signal });
        if (!response.ok) throw new Error("Image unavailable");
        const blob = await response.blob();
        const { heicTo } = await import("heic-to");
        const jpeg = await heicTo({ blob, type: "image/jpeg", quality: 0.9 });
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(jpeg);
        setConverted({ source: src, url: objectUrl });
      } catch {
        if (!controller.signal.aborted) {
          setConverted({ source: src, url: "/no-image.svg" });
          errorHandler.current?.();
        }
      }
    }
    void convert();
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src]);
  const displaySrc = isHeicUrl(src) ? (converted?.source === src ? converted.url : null) : src;

  // 変換中の場合はスピナーを表示
  if (!displaySrc) {
    return (
      <>
        <style>
          {`
            @keyframes heic-spinner-rotation {
              0% { transform: rotate(0deg); }
              100% { transform: rotate(360deg); }
            }
          `}
        </style>
        <div
          className={className}
          style={{
            ...style,
            width: "100%",
            height: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: "#f5f5f5",
          }}
        >
          <div
            style={{
              width: "24px",
              height: "24px",
              border: "2px solid #e0e0e0",
              borderTop: "2px solid #666",
              borderRadius: "50%",
              animation: "heic-spinner-rotation 1s linear infinite",
            }}
          />
        </div>
      </>
    );
  }

  // 通常の画像表示
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={displaySrc}
      alt={alt}
      width={width}
      height={height}
      className={className}
      style={style}
      onLoad={onLoad}
      onError={onError}
    />
  );
}
