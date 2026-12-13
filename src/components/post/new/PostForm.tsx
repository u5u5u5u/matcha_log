"use client";

import { createPost, updatePost } from "@/app/actions/posts";
import { uploadPostImage } from "@/app/actions/blob";
import { Button } from "@/components/util/button";
import { parsePost } from "@/lib/data/post-input";
import { tasteAxes, type TasteAxis, type TasteValues } from "@/lib/taste";
import type { Post } from "@/types/post";
import { useRouter } from "next/navigation";
import { useState, type ChangeEventHandler, type FormEvent } from "react";
import {
  CategoryField, CommentField, CoordinatesField, ImageUploadField, RatingSliders, ShopField, TitleField,
} from "./fields";
import styles from "./PostForm.module.scss";

export default function PostForm({ post }: { post?: Post }) {
  const router = useRouter();
  const [originalUrls] = useState(() => post?.images.map(image => image.url) ?? []);
  const [photos, setPhotos] = useState<{ files: File[]; urls: string[] }>({ files: [], urls: originalUrls });
  const [fields, setFields] = useState(() => ({
    title: post?.title ?? "",
    category: post?.category ?? "SWEET",
    shop: post?.shop?.name ?? "",
    shopLat: post?.shop?.lat?.toString() ?? "",
    shopLng: post?.shop?.lng?.toString() ?? "",
    comment: post?.comment ?? "",
  }));
  const [changedTaste, setChangedTaste] = useState<Partial<TasteValues>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [processingImages, setProcessingImages] = useState(false);

  const updateText: ChangeEventHandler<HTMLInputElement | HTMLTextAreaElement> = ({ currentTarget }) => {
    const { name, value } = currentTarget;
    setFields(previous => ({ ...previous, [name]: value }));
  };

  const rating = (key: TasteAxis) => changedTaste[key] === undefined ? post?.[key] ?? null : changedTaste[key];
  const legacy = (key: TasteAxis) => changedTaste[key] === undefined ? post?.legacyTaste[key] ?? null : null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || processingImages) return;
    setError(null);

    if (photos.urls.length === 0) {
      setError("写真を1枚以上追加してください。");
      return;
    }
    const form = new FormData(event.currentTarget);
    form.set("category", fields.category);
    for (const { key } of tasteAxes) {
      const value = changedTaste[key];
      if (value !== undefined) form.set(key, String(value ?? ""));
    }
    for (const url of photos.urls) form.append("images[]", url);
    if (!parsePost(form, originalUrls).success) {
      setError("品名・店舗位置・写真の入力を確認してください。");
      return;
    }

    setSaving(true);
    try {
      const uploadedUrls = await Promise.all(photos.files.map(async file => {
        const upload = new FormData();
        upload.append("file", file);
        const result = await uploadPostImage(upload);
        if (!result.url) throw new Error(result.error || "写真をアップロードできませんでした。");
        return result.url;
      }));
      form.delete("images[]");
      const existingUrls = photos.urls.filter(url => !url.startsWith("blob:"));
      for (const url of [...existingUrls, ...uploadedUrls]) form.append("images[]", url);

      const result = post ? await updatePost(post.id, form) : await createPost(form);
      if (result.error) {
        setError(result.error);
      } else {
        router.push("/posts");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "投稿の保存に失敗しました。");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className={styles.form} onSubmit={handleSubmit}>
      <h1>{post ? "投稿を編集" : "新しい投稿"}</h1>
      <p className={styles.instructions}>写真・品名・カテゴリは必須です。</p>
      <fieldset disabled={saving} className={styles.fields}>
        <ImageUploadField initialUrls={originalUrls}
          onUpload={(files, urls) => setPhotos({ files, urls })}
          onProcessingChange={setProcessingImages} disabled={saving} />

        <TitleField value={fields.title} onChange={updateText} />
        <CategoryField value={fields.category}
          onChange={category => setFields(previous => ({ ...previous, category }))} />
        <RatingSliders
          bitterness={rating("bitterness")}
          richness={rating("richness")}
          sweetness={rating("sweetness")}
          legacyTaste={{ bitterness: legacy("bitterness"), richness: legacy("richness"), sweetness: legacy("sweetness") }}
          onChange={(key, value) => setChangedTaste(previous => ({ ...previous, [key]: value }))}
        />

        <ShopField value={fields.shop} onChange={updateText} />
        {post && (
          <details className={styles.coordinates}>
            <summary>店舗の位置情報（任意）</summary>
            <CoordinatesField latValue={fields.shopLat} lngValue={fields.shopLng} onChange={updateText} />
          </details>
        )}
        <CommentField value={fields.comment} onChange={updateText} />
      </fieldset>

      {error && <p className={styles.error} role="alert">{error}</p>}
      <Button type="submit" disabled={saving || processingImages}>
        {saving ? "保存中…" : post ? "保存" : "投稿する"}
      </Button>
    </form>
  );
}
