import React from "react";
import dynamic from "next/dynamic";
import styles from "./ImageUploadField.module.scss";
import { Asterisk } from "lucide-react";

const UploadImage = dynamic(
  () => import("@/components/post/edit/PostUploadImage"),
  { ssr: false },
);

type Props = {
  onUpload: (files: File[], urls: string[]) => void;
  initialUrls?: string[];
  maxCount?: number;
  disabled?: boolean;
  onProcessingChange?: (processing: boolean) => void;
};

export default function ImageUploadField({
  onUpload,
  initialUrls = [],
  maxCount = 3,
  disabled = false,
  onProcessingChange,
}: Props) {
  return (
    <div className={styles.field}>
      <label>
        写真（1枚以上・1枚4MBまで）
        <Asterisk size={12} color={"#dc3545"} />
      </label>
      <UploadImage
        onUpload={onUpload}
        maxCount={maxCount}
        initialUrls={initialUrls}
        disabled={disabled}
        onProcessingChange={onProcessingChange}
      />
    </div>
  );
}
