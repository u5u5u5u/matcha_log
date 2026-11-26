"use server";

import { getCurrentUser } from "@/lib/auth";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { storeMedia } from "@/lib/mediaStore";
import type { MediaKind } from "@/lib/storageUrl";

async function upload(form: FormData, kind: MediaKind): Promise<{ url: string; error?: never } | { error: string; url?: never }> {
  try {
    const user = await getCurrentUser();
    if (!user) return { error: "ログインしてください" };
    const file = form.get("file");
    if (!file || typeof file === "string") return { error: "ファイルがありません" };
    const { env } = await getCloudflareContext({ async: true });
    return await storeMedia(env, user.id, kind, file);
  } catch {
    return { error: "画像のアップロードに失敗しました" };
  }
}

export async function uploadPostImage(form: FormData) {
  return upload(form, "post");
}

export async function uploadUserIcon(form: FormData) {
  return upload(form, "icon");
}
