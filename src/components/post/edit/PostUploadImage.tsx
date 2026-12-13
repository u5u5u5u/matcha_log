"use client";
import { Upload } from "lucide-react";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import styles from "./PostUploadImage.module.scss";
import { compressImage, getFileSizeMB } from "@/lib/imageUtils";
import Modal from "@/components/util/Modal";
import type { DraftPhotos, LocalPhoto } from "../new/postDrafts";

export default function PostUploadImage({
  onUpload,
  maxCount = 3,
  initialPhotos,
  disabled = false,
  onProcessingChange,
}: {
  onUpload: (photos: DraftPhotos) => void;
  maxCount?: number;
  initialPhotos: DraftPhotos;
  disabled?: boolean;
  onProcessingChange?: (processing: boolean) => void;
}) {
  const [urls, setUrls] = useState(initialPhotos.urls);
  const [files, setFiles] = useState(initialPhotos.files);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [loadedImages, setLoadedImages] = useState<Set<string>>(() => new Set(initialPhotos.urls));
  const [isGuideModalOpen, setIsGuideModalOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (initialPhotos.files.length === 0) return;
    const previews = initialPhotos.files.map(({ preview }) => URL.createObjectURL(preview));
    setUrls([...initialPhotos.urls, ...previews]);
    return () => previews.forEach(url => URL.revokeObjectURL(url));
  }, [initialPhotos]);
  useEffect(() => {
    onProcessingChange?.(isUploading);
  }, [isUploading, onProcessingChange]);

  // クリーンアップ: コンポーネントのアンマウント時のみObject URLを解放
  const urlsRef = useRef<string[]>([]);

  useEffect(() => {
    urlsRef.current = urls;
  }, [urls]);

  useEffect(() => {
    return () => {
      urlsRef.current.forEach((url) => {
        if (url.startsWith("blob:")) {
          URL.revokeObjectURL(url);
        }
      });
    };
  }, []);

  // モバイルデバイスの判定を行う
  useEffect(() => {
    // モバイルデバイスの判定をより詳細に行う
    const checkIsMobile = () => {
      const userAgent = navigator.userAgent;
      const mobileRegex =
        /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i;
      const isTouchDevice =
        "ontouchstart" in window || navigator.maxTouchPoints > 0;
      const isSmallScreen = window.innerWidth <= 768;

      // より厳密な判定
      const isMobileDevice =
        mobileRegex.test(userAgent) ||
        (isTouchDevice && isSmallScreen) ||
        "orientation" in window;

      setIsMobile(isMobileDevice);
    };

    checkIsMobile();
    window.addEventListener("resize", checkIsMobile);

    return () => window.removeEventListener("resize", checkIsMobile);
  }, []);

  //  画像の読み込み完了処理
  const handleImageLoad = (url: string) => {
    setLoadedImages((prev) => new Set([...prev, url]));
  };

  // 画像の読み込みエラー処理
  const handleImageError = (url: string) => {
    console.error("Image failed to load:", url);

    // Blob URLの場合、詳細情報を出力（fetchはしない）
    if (url.startsWith("blob:")) {
      console.error("Blob URL詳細:", {
        url,
        valid: url.length > 5,
        protocol: url.substring(0, 5),
      });
    }

    // エラーの場合も読み込み完了として扱う（表示はされないが、レイアウトは保持）
    setLoadedImages((prev) => new Set([...prev, url]));
  };

  // ファイルアップロード処理
  const uploadFiles = async (selectedFiles: FileList | File[]) => {
    if (disabled || isUploading) return;

    setIsUploading(true);
    const fileArray = Array.from(selectedFiles);

    // 画像ファイル（HEIC含む）をフィルタリング
    const imageFiles = fileArray.filter(
      (file) => file.type.startsWith("image/") || isHeicFile(file),
    );

    // ファイルサイズをチェック（4MB制限）
    // HEICファイルは元のファイルサイズで判定（変換後のサイズではない）
    const MAX_FILE_SIZE = 4 * 1024 * 1024; // 4MB
    const oversizedFiles = imageFiles.filter(
      (file) => file.size > MAX_FILE_SIZE,
    );

    if (oversizedFiles.length > 0) {
      const fileNames = oversizedFiles.map((f) => f.name).join(", ");
      alert(
        `以下のファイルが大きすぎます（4MB以下にしてください）：\n${fileNames}`,
      );
      setIsUploading(false);
      return;
    }

    // 最大数を超えないようにファイルを制限
    const remainingSlots = Math.max(maxCount - urls.length, 0);
    const validFiles = imageFiles.slice(0, remainingSlots);

    if (validFiles.length === 0) {
      setIsUploading(false);
      return;
    }

    try {
      // HEICファイルとその他の画像ファイルを処理
      const processedFilesAndUrls: (LocalPhoto & { url: string })[] = [];

      for (const file of validFiles) {
        try {
          let fileForSaving = file; // 保存用ファイル（HEICの場合は元のまま）
          let previewUrl = ""; // プレビュー用URL
          let preview: Blob = file;

          if (isHeicFile(file)) {
            try {
              // HEICファイルの場合：
              // 1. 保存用は元のHEICファイルをそのまま使用
              fileForSaving = file;

              // 2. プレビュー用にPNGに変換
              const convertResult = await convertHeicToPng(file);
              previewUrl = convertResult.url;
              preview = convertResult.blob;

              console.log(
                `HEICファイルを処理: 保存用=${getFileSizeMB(file).toFixed(
                  2,
                )}MB (HEIC), プレビュー用=${(
                  convertResult.blob.size /
                  (1024 * 1024)
                ).toFixed(2)}MB (PNG)`,
              );
            } catch (convertError) {
              throw convertError;
            }
          } else {
            // 通常の画像ファイルの場合
            let processedFile = file;

            // ファイルサイズが2MBを超える場合は圧縮
            const COMPRESS_THRESHOLD = 2 * 1024 * 1024; // 2MB
            if (processedFile.size > COMPRESS_THRESHOLD) {
              try {
                processedFile = await compressImage(
                  processedFile,
                  1200,
                  1200,
                  0.8,
                );
                console.log(
                  `画像を圧縮しました: ${getFileSizeMB(file).toFixed(
                    2,
                  )}MB → ${getFileSizeMB(processedFile).toFixed(2)}MB`,
                );
              } catch (compressionError) {
                console.warn(
                  "画像圧縮に失敗しました。元のファイルを使用します:",
                  compressionError,
                );
                // 圧縮に失敗した場合は元のファイルを使用
              }
            }

            fileForSaving = processedFile;
            preview = processedFile;
            previewUrl = URL.createObjectURL(processedFile);
          }

          processedFilesAndUrls.push({
            file: fileForSaving,
            preview,
            url: previewUrl,
          });
        } catch (fileError) {
          console.error(`ファイル ${file.name} の処理に失敗:`, fileError);

          // エラーメッセージを表示
          const errorMessage =
            fileError instanceof Error
              ? fileError.message
              : `ファイル ${file.name} の処理に失敗しました。`;

          console.error("エラーメッセージ:", errorMessage);

          // このファイルをスキップして続行
          continue;
        }
      }

      // 処理に成功したファイルがある場合のみ状態を更新
      if (processedFilesAndUrls.length > 0) {
        // 成功した変換結果を取得
        const newFiles = processedFilesAndUrls.map(({ file, preview }) => ({ file, preview }));
        const newPreviewUrls = processedFilesAndUrls.map((item) => item.url);

        // ステートを更新
        const updatedFiles = [...files, ...newFiles];
        const updatedUrls = [...urls, ...newPreviewUrls];

        setFiles(updatedFiles);
        setUrls(updatedUrls);

        onUpload({ files: updatedFiles, urls: updatedUrls.filter(url => !url.startsWith("blob:")) });
      }
    } catch (error) {
      console.error("ファイル処理エラー:", error);
    }

    setIsUploading(false);
  };

  // ファイル選択時の処理
  const handleChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList) return;

    // HEICファイルがある場合は事前に警告
    const heicFiles = Array.from(fileList).filter((file) => isHeicFile(file));
    if (heicFiles.length > 0) {
      const heicFileNames = heicFiles.map((f) => f.name).join(", ");
      const proceed = confirm(
        `以下のHEIC形式のファイルが選択されています：\n${heicFileNames}\n\n` +
          `HEIC形式はブラウザでサポートされていない可能性があります。\n` +
          `変換を試行しますが、失敗する場合があります。\n\n` +
          `続行しますか？（推奨：JPEG/PNG形式に変換してからアップロード）`,
      );

      if (!proceed) {
        // ファイル選択をリセット
        if (inputRef.current) {
          inputRef.current.value = "";
        }
        return;
      }
    }

    await uploadFiles(fileList);

    // ファイル選択後にinputをリセット（同じファイルを再選択可能にする）
    if (inputRef.current) {
      inputRef.current.value = "";
    }
  };

  // ドラッグオーバーイベントの処理
  const handleDragOver = (e: React.DragEvent) => {
    if (isMobile) {
      e.preventDefault();
      e.stopPropagation();
      return false;
    }
    e.preventDefault();
    setIsDragOver(true);
  };

  // ドラッグリーブイベントの処理
  const handleDragLeave = (e: React.DragEvent) => {
    if (isMobile) {
      e.preventDefault();
      e.stopPropagation();
      return false;
    }
    e.preventDefault();
    setIsDragOver(false);
  };

  // ドロップイベントの処理
  const handleDrop = async (e: React.DragEvent) => {
    if (isMobile) {
      e.preventDefault();
      e.stopPropagation();
      return false;
    }
    e.preventDefault();
    setIsDragOver(false);

    const files = e.dataTransfer.files;
    if (files.length > 0) {
      await uploadFiles(files);
    }
  };

  // ドラッグイベントの完全な無効化（モバイル時）
  const preventDragEvents = (e: React.DragEvent) => {
    if (isMobile) {
      e.preventDefault();
      e.stopPropagation();
      return false;
    }
    e.preventDefault();
  };

  // 画像削除時の処理
  const handleRemove = (idx: number) => {
    if (isUploading) return;
    // 削除されるURLがObject URLの場合はメモリリークを防ぐためにrevokeする
    const removedUrl = urls[idx];
    if (removedUrl && removedUrl.startsWith("blob:")) {
      URL.revokeObjectURL(removedUrl);
    }

    const newUrls = urls.filter((_, i) => i !== idx);
    const fileIndex = urls.slice(0, idx).filter(url => url.startsWith("blob:")).length;
    const newFiles = removedUrl.startsWith("blob:") ? files.filter((_, i) => i !== fileIndex) : files;

    // 読み込み状態からも削除されたURLを除去
    setLoadedImages((prev) => {
      const newSet = new Set(prev);
      newSet.delete(removedUrl);
      return newSet;
    });

    setUrls(newUrls);
    setFiles(newFiles);
    onUpload({ files: newFiles, urls: newUrls.filter(url => !url.startsWith("blob:")) });
  };

  // クリックイベントでファイル選択ダイアログを開く
  const handleClick = () => {
    if (!disabled && urls.length < maxCount && !isUploading) {
      inputRef.current?.click();
    }
  };

  // スマホでのタッチ体験向上
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (isMobile && urls.length < maxCount && !isUploading) {
      // タッチフィードバックのためのクラス追加などの処理
      e.currentTarget.style.transform = "scale(0.98)";
    }
  };

  // タッチ終了時のスタイルリセット
  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (isMobile) {
      e.currentTarget.style.transform = "";
    }
  };

  const handleUploadTileKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      handleClick();
    }
  };

  // ファイルがheic形式かどうかをチェックする関数
  const isHeicFile = (file: File) => {
    // MIMEタイプまたはファイル拡張子でHEICファイルを判定
    const isHeicByType =
      file.type === "image/heic" || file.type === "image/heif";
    const isHeicByName =
      /\.heic$/i.test(file.name) || /\.heif$/i.test(file.name);
    const isHeic = isHeicByType || isHeicByName;

    return isHeic;
  };

  // heicファイルをpngに変換する
  const convertHeicToPng = async (file: File) => {
    try {
      const { heicTo } = await import("heic-to");
      const pngBlob = await heicTo({
        blob: file,
        type: "image/png",
        quality: 0.9,
      });

      if (pngBlob.size === 0) {
        throw new Error("変換されたファイルのサイズが0です");
      }

      const convertedUrl = URL.createObjectURL(pngBlob);

      return { blob: pngBlob, url: convertedUrl };
    } catch (error) {
      console.error("HEIC to PNG conversion failed:", error);

      // エラーの詳細を判定してユーザーフレンドリーなメッセージを表示
      if (error && typeof error === "object" && "code" in error) {
        if (error.code === 2) {
          throw new Error(
            "HEIC形式はこのブラウザではサポートされていません。\nファイルをJPEGまたはPNG形式に変換してからアップロードしてください。",
          );
        }
      }

      throw new Error(
        "HEIC画像の変換に失敗しました。\nJPEGまたはPNG形式でアップロードしてください。",
      );
    }
  };

  const canAddMore = urls.length < maxCount;

  return (
    <div className={styles.container}>
      <input
        type="file"
        accept="image/*,.heic,.HEIC"
        ref={inputRef}
        onChange={handleChange}
        multiple
        disabled={disabled || isUploading}
        style={{ display: "none" }}
      />

      <div className={styles.previewContainer}>
        {urls.map((url, idx) => {
          const isLoaded = loadedImages.has(url);

          return (
            <div
              key={`preview-${idx}-${url.substring(url.lastIndexOf("/") + 1)}`}
              className={`${styles.previewItem} ${
                !isLoaded ? styles.loading : ""
              }`}
            >
              <Image
                src={url}
                alt="preview"
                width={80}
                height={80}
                className={styles.previewImage}
                unoptimized
                onLoad={() => handleImageLoad(url)}
                onError={() => handleImageError(url)}
              />
              {!isLoaded && (
                <div className={styles.imageLoading}>
                  <div className={styles.imageSpinner}></div>
                </div>
              )}

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleRemove(idx);
                }}
                className={styles.removeButton}
                aria-label="画像を削除"
              >
                ×
              </button>
            </div>
          );
        })}

        {canAddMore && (
          <div
            className={`${styles.uploadTile} ${
              !isMobile && isDragOver ? styles.dragOver : ""
            } ${isUploading ? styles.uploading : ""}`}
            onDragOver={!isMobile ? handleDragOver : preventDragEvents}
            onDragLeave={!isMobile ? handleDragLeave : preventDragEvents}
            onDragEnter={!isMobile ? preventDragEvents : preventDragEvents}
            onDrop={!isMobile ? handleDrop : preventDragEvents}
            onTouchStart={isMobile ? handleTouchStart : undefined}
            onTouchEnd={isMobile ? handleTouchEnd : undefined}
            onClick={handleClick}
            onKeyDown={handleUploadTileKeyDown}
            role="button"
            tabIndex={0}
            aria-label="画像を追加"
            aria-disabled={disabled || isUploading}
          >
            {isUploading ? (
              <div className={styles.spinner}></div>
            ) : (
              <div className={styles.tileContent}>
                <Upload size={24} />
                <span>追加</span>
              </div>
            )}
          </div>
        )}
      </div>

      <div className={styles.helperActions}>
        <button
          type="button"
          className={styles.helpButton}
          onClick={() => setIsGuideModalOpen(true)}
        >
          画像アップロードの説明を見る
        </button>
      </div>

      <Modal
        isOpen={isGuideModalOpen}
        onClose={() => setIsGuideModalOpen(false)}
        title="画像アップロードの説明"
      >
        <div className={styles.guideModalContent}>
          <h3>画像アップロードの説明</h3>
          <ul>
            <li>画像は最大{maxCount}枚まで選択できます。</li>
            <li>推奨形式はJPEG/PNGです（HEIC形式も変換を試行します）。</li>
            <li>1ファイルあたり4MB以下でアップロードしてください。</li>
            <li>2MBを超える画像は自動で圧縮されます。</li>
            <li>HEIC形式は環境によって変換に失敗する場合があります。</li>
          </ul>
        </div>
      </Modal>
    </div>
  );
}
