export type MediaKind = "post" | "icon";

const uploadKey = /^(post|icon)\/([\w-]{1,128})\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp|gif|heic|heif|avif)$/;
const importedKey = /^imported\/[a-f0-9]{64}\.(jpg|jpeg|png|webp|gif|heic|heif|avif)$/;

export function mediaKey(url: string): string | null {
  if (!url.startsWith("/media/")) return null;
  const key = url.slice("/media/".length);
  return uploadKey.test(key) || importedKey.test(key) ? key : null;
}

export function ownsMedia(key: string, owner: string, kind: MediaKind): boolean {
  const match = uploadKey.exec(key);
  return match !== null && match[1] === kind && match[2] === owner;
}

export function isHeicUrl(url: string): boolean {
  return /\.hei[cf]$/i.test(url);
}
