"use client";

import { createPost, updatePost } from "@/app/actions/posts";
import { uploadPostImage } from "@/app/actions/blob";
import { Button } from "@/components/util/button";
import { parsePost } from "@/lib/data/post-input";
import type { PostPlace } from "@/lib/places";
import { tasteAxes, type TasteAxis, type TasteValues } from "@/lib/taste";
import type { Post } from "@/types/post";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ChangeEventHandler, type FormEvent } from "react";
import { CategoryField, CommentField, ImageUploadField, RatingSliders, TitleField } from "./fields";
import PlacePicker from "./fields/PlacePicker";
import styles from "./PostForm.module.scss";
import { deletePostDraft, readPostDraft, savePostDraft, type PostDraft } from "./postDrafts";

export default function PostForm({ accountId, post }: { accountId: string; post?: Post }) {
  const router = useRouter();
  const [originalUrls] = useState(() => post?.images.map(image => image.url) ?? []);
  const [draft, setDraft] = useState<PostDraft>(() => ({
    id: "",
    fields: {
      title: post?.title ?? "", category: post?.category ?? "SWEET", shop: post?.shop?.name ?? "",
      shopLat: post?.shop?.lat?.toString() ?? "", shopLng: post?.shop?.lng?.toString() ?? "",
      comment: post?.comment ?? "",
    },
    place: post?.shop ? { ...post.shop, source: "saved" } : null,
    taste: {},
    photos: { urls: originalUrls, files: [] },
  }));
  const currentDraft = useRef(draft);
  const [photoSeed, setPhotoSeed] = useState({ key: "initial", photos: draft.photos });
  const [previousDraft, setPreviousDraft] = useState<PostDraft | null>();
  const [draftStatus, setDraftStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [processingImages, setProcessingImages] = useState(false);
  const draftKey = JSON.stringify([accountId, post?.id ?? "new"]);
  const { fields, photos, taste: changedTaste } = draft;
  const place: PostPlace | null = draft.place !== undefined ? draft.place
    : post?.shop && fields.shop === post.shop.name
      && fields.shopLat === (post.shop.lat?.toString() ?? "") && fields.shopLng === (post.shop.lng?.toString() ?? "")
      ? { ...post.shop, source: "saved" }
      : fields.shop.trim() ? { source: "manual", name: fields.shop.trim(), prefecture: null, municipality: null } : null;

  useEffect(() => {
    let active = true;
    void readPostDraft(draftKey).then(previous => {
      if (active) setPreviousDraft(previous);
    }, () => {
      if (!active) return;
      setDraftStatus("error");
      setPreviousDraft(null);
    });
    return () => { active = false; };
  }, [draftKey]);

  function applyDraft(next: PostDraft) {
    currentDraft.current = next;
    setDraft(next);
  }

  function changeDraft(changes: Partial<Omit<PostDraft, "id">>) {
    const current = currentDraft.current;
    const next = { ...current, ...changes, id: current.id || crypto.randomUUID() };
    applyDraft(next);
    setDraftStatus("saving");
    void savePostDraft(draftKey, next).then(() => {
      if (currentDraft.current === next) setDraftStatus("saved");
    }, () => {
      if (currentDraft.current === next) setDraftStatus("error");
    });
  }

  function resumeDraft(previous: PostDraft) {
    applyDraft(previous);
    setPhotoSeed({ key: previous.id, photos: previous.photos });
    setPreviousDraft(null);
    setDraftStatus("saved");
  }

  function discardDraft(previous: PostDraft) {
    setPreviousDraft(null);
    void deletePostDraft(draftKey, previous.id).catch(() => {
      if (!currentDraft.current.id) setDraftStatus("error");
    });
  }

  const updateText: ChangeEventHandler<HTMLInputElement | HTMLTextAreaElement> = ({ currentTarget }) => {
    const { name, value } = currentTarget;
    changeDraft({ fields: { ...currentDraft.current.fields, [name]: value } });
  };

  const rating = (key: TasteAxis) => changedTaste[key] === undefined ? post?.[key] ?? null : changedTaste[key];

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || processingImages || previousDraft !== null) return;
    setError(null);

    if (photos.urls.length + photos.files.length === 0) {
      setAttempted(true);
      const add = event.currentTarget.querySelector<HTMLButtonElement>('button[aria-label="画像を追加"]');
      add?.focus({ preventScroll: true });
      add?.scrollIntoView({ block: "center" });
      return;
    }
    const form = new FormData(event.currentTarget);
    form.set("category", fields.category);
    if (place?.source === "saved") {
      form.set("shopId", place.id);
    } else if (place?.source === "geoapify") {
      form.set("geoapifyId", place.id);
    } else if (place) {
      form.set("shop", place.name);
      form.set("shopPrefecture", place.prefecture ?? "");
      form.set("shopMunicipality", place.municipality ?? "");
      // Retain coordinates in drafts saved before the picker was introduced.
      if (draft.place === undefined) {
        form.set("shopLat", fields.shopLat);
        form.set("shopLng", fields.shopLng);
      }
    }
    for (const { key } of tasteAxes) {
      const value = changedTaste[key];
      if (value !== undefined) form.set(key, String(value ?? ""));
    }
    for (const url of photos.urls) form.append("images[]", url);
    // Count local photos in the preflight validation before they have uploaded URLs.
    photos.files.forEach((_, index) => form.append("images[]", `pending-photo:${index}`));
    if (!parsePost(form, originalUrls).success) {
      setError("品名・場所・写真の入力を確認してください。");
      return;
    }

    setSaving(true);
    try {
      const uploadedUrls = await Promise.all(photos.files.map(async ({ file }) => {
        const upload = new FormData();
        upload.append("file", file);
        const result = await uploadPostImage(upload);
        if (!result.url) throw new Error(result.error || "写真をアップロードできませんでした。");
        return result.url;
      }));
      form.delete("images[]");
      for (const url of [...photos.urls, ...uploadedUrls]) form.append("images[]", url);

      const result = post ? await updatePost(post.id, form) : await createPost(form);
      if (result.error) {
        setError(result.error);
      } else {
        if (draft.id) await deletePostDraft(draftKey, draft.id).catch(() => {});
        router.push("/posts");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "投稿の保存に失敗しました。");
    } finally {
      setSaving(false);
    }
  }

  const blocked = saving || previousDraft !== null;
  return (
    <form className={styles.form} onSubmit={handleSubmit} onInvalidCapture={() => setAttempted(true)}>
      <h1>{post ? "投稿を編集" : "新しい投稿"}</h1>
      <p className={styles.instructions}>写真・品名・カテゴリは必須です。</p>
      {previousDraft && (
        <div className={styles.draftPrompt}>
          <p>この端末に下書きがあります。</p>
          <div className={styles.draftActions}>
            <Button type="button" onClick={() => resumeDraft(previousDraft)}>下書きから再開</Button>
            <Button type="button" variant="ghost" onClick={() => discardDraft(previousDraft)}>下書きを破棄</Button>
          </div>
        </div>
      )}
      {draftStatus !== "idle" && (
        <p className={styles.draftStatus} role="status">
          {draftStatus === "saved" ? "下書きを端末に保存しました。" :
            draftStatus === "saving" ? "下書きを保存中…" : "端末の下書き保存を利用できません。"}
        </p>
      )}
      <fieldset disabled={blocked} className={styles.fields}>
        <ImageUploadField key={photoSeed.key} initialPhotos={photoSeed.photos}
          onUpload={photos => changeDraft({ photos })}
          onProcessingChange={setProcessingImages} disabled={blocked} />

        {attempted && !photos.urls.length && !photos.files.length && (
          <p className={styles.error} role="alert">写真を1枚以上追加してください。</p>
        )}
        <TitleField value={fields.title} onChange={updateText} />
        <CategoryField value={fields.category}
          onChange={category => changeDraft({ fields: { ...currentDraft.current.fields, category } })} />
        <RatingSliders
          bitterness={rating("bitterness")}
          richness={rating("richness")}
          sweetness={rating("sweetness")}
          onChange={(key: TasteAxis, value: TasteValues[TasteAxis]) =>
            changeDraft({ taste: { ...currentDraft.current.taste, [key]: value } })}
        />

        <PlacePicker place={place} onChange={selection => changeDraft({ place: selection })} />
        <CommentField value={fields.comment} onChange={updateText} />
      </fieldset>

      {error && <p className={styles.error} role="alert">{error}</p>}
      <Button type="submit" disabled={blocked || processingImages}>
        {saving ? "保存中…" : post ? "保存" : "投稿する"}
      </Button>
    </form>
  );
}
