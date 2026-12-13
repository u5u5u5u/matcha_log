"use client";
import {
  CategoryField,
  CommentField,
  CoordinatesField,
  ImageUploadField,
  RatingSliders,
  ShopField,
  TitleField,
} from "@/components/post/new/fields";
import { Button } from "@/components/util/button";
import type { Post } from "@/types/post";
import { useRouter } from "next/navigation";
import React, { useState } from "react";
import { z } from "zod";
import styles from "./PostEditForm.module.scss";
import { uploadPostImage } from "@/app/actions/blob";
import { updatePost } from "@/app/actions/posts";
import { tasteAxes, TASTE_MAX, type TasteAxis, type TasteValues } from "@/lib/taste";

const schema = z.object({
  title: z.string().min(1, "タイトルは必須です"),
  category: z.enum(["SWEET", "DRINK"]),
  bitterness: z.number().int().min(1).max(TASTE_MAX).nullable(),
  richness: z.number().int().min(1).max(TASTE_MAX).nullable(),
  sweetness: z.number().int().min(1).max(TASTE_MAX).nullable(),
  comment: z.string().optional(),
  shop: z.string().optional(),
  shopLat: z.string().optional(),
  shopLng: z.string().optional(),
  images: z.array(z.string()).min(1, "画像は最低1枚必要です"),
});

type FormData = z.infer<typeof schema>;

interface Props {
  postId: string;
  initialPost: Post;
}

export default function PostEditForm({ postId, initialPost }: Props) {
  const router = useRouter();
  const [form, setForm] = useState<FormData>({
    title: initialPost.title || "",
    category: initialPost.category || "SWEET",
    bitterness: initialPost.bitterness,
    richness: initialPost.richness,
    sweetness: initialPost.sweetness,
    comment: initialPost.comment || "",
    shop: initialPost.shop?.name || "",
    shopLat: initialPost.shop?.lat?.toString() || "",
    shopLng: initialPost.shop?.lng?.toString() || "",
    images: initialPost.images?.map((img: { url: string }) => img.url) || [],
  });
  const [imageFiles, setImageFiles] = useState<File[]>([]);
  const [changedRatings, setChangedRatings] = useState<Partial<TasteValues>>({});
  const [imageUrls, setImageUrls] = useState<string[]>(
    initialPost.images?.map((img: { url: string }) => img.url) || [],
  );
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleChange = (
    e: React.ChangeEvent<
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >,
  ) => {
    const { name, value, type } = e.target;
    setForm(previous => ({ ...previous, [name]: type === "number" ? Number(value) : value }));
  };

  const handleImageUpload = (files: File[], urls: string[]) => {
    setImageFiles(files);
    setImageUrls(urls);
    setForm(previous => ({ ...previous, images: urls }));
  };

  const handleRatingChange = (
    name: TasteAxis,
    value: number | null,
  ) => {
    setForm((prev) => ({ ...prev, [name]: value }));
    setChangedRatings(previous => ({ ...previous, [name]: value }));
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const fields = new FormData(e.currentTarget);
      const submitted = schema.parse({
        ...form,
        title: fields.get("title"),
        comment: fields.get("comment"),
        shop: fields.get("shop"),
        shopLat: fields.get("shopLat"),
        shopLng: fields.get("shopLng"),
      });

      // 新しい画像ファイルがある場合は先にアップロード
      let finalImageUrls: string[] = [];

      // 既存の画像URLs（blob:で始まらないもの）
      const existingImageUrls = imageUrls.filter(
        (url) => !url.startsWith("blob:"),
      );

      // 新しい画像ファイルをアップロード
      if (imageFiles.length > 0) {
        const uploadPromises = imageFiles.map(async (file) => {
          const formData = new FormData();
          formData.append("file", file);

          const result = await uploadPostImage(formData);

          if (result.error) {
            throw new Error(result.error);
          }

          return result.url || "";
        });

        const uploadedUrls = await Promise.all(uploadPromises);
        finalImageUrls = [...existingImageUrls, ...uploadedUrls];
      } else {
        finalImageUrls = existingImageUrls;
      }

      // APIにPOSTリクエスト
      const fd = new FormData();
      fd.append("title", submitted.title);
      fd.append("category", submitted.category);
      for (const { key } of tasteAxes) {
        const value = changedRatings[key];
        if (value !== undefined) fd.append(key, String(value ?? ""));
      }
      fd.append("comment", submitted.comment || "");
      fd.append("shop", submitted.shop || "");
      fd.append("shopLat", submitted.shopLat || "");
      fd.append("shopLng", submitted.shopLng || "");

      // 最終的な画像URLを追加
      finalImageUrls.forEach((url) => {
        if (url) {
          fd.append("images[]", url);
        }
      });

      const data = await updatePost(postId, fd);
      if (data.error) {
        setError(data.error);
      } else {
        router.push("/posts");
      }
    } catch (err) {
      if (err instanceof z.ZodError) {
        setError(err.issues[0]?.message || "入力内容に誤りがあります");
      } else if (err instanceof Error) {
        setError(err.message);
      } else {
        setError("入力内容に誤りがあります");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <form className={styles.form} onSubmit={handleSubmit}>
      <TitleField value={form.title} onChange={handleChange} />

      <CategoryField
        value={form.category}
        onChange={(category) => setForm(previous => ({ ...previous, category }))}
      />

      <ShopField value={form.shop || ""} onChange={handleChange} />

      <CoordinatesField
        latValue={form.shopLat || ""}
        lngValue={form.shopLng || ""}
        onChange={handleChange}
      />

      <ImageUploadField
        onUpload={handleImageUpload}
        initialUrls={imageUrls}
        maxCount={3}
      />

      <RatingSliders
        bitterness={form.bitterness}
        richness={form.richness}
        sweetness={form.sweetness}
        legacyTaste={{
          bitterness: changedRatings.bitterness === undefined ? initialPost.legacyTaste.bitterness : null,
          richness: changedRatings.richness === undefined ? initialPost.legacyTaste.richness : null,
          sweetness: changedRatings.sweetness === undefined ? initialPost.legacyTaste.sweetness : null,
        }}
        onChange={handleRatingChange}
      />

      <CommentField value={form.comment || ""} onChange={handleChange} />

      {error && <div className={styles.error}>{error}</div>}
      <Button type="submit" disabled={loading}>
        {loading ? "保存中..." : "保存"}
      </Button>
    </form>
  );
}
