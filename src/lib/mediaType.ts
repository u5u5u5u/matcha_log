const imageTypes = {
  jpg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp",
  heic: "image/heic", heif: "image/heif", avif: "image/avif",
} as const;
type Extension = keyof typeof imageTypes;
export const MAX_FILE_SIZE = 4 * 1024 * 1024;

function imageExtension(bytes: Uint8Array): Extension | null {
  if (bytes.length < 12) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number, n: number) => String.fromCharCode(...bytes.subarray(at, at + n));
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a &&
      bytes.length >= 33 && tag(12, 4) === "IHDR" && view.getUint32(16) && view.getUint32(20)) return "png";
  if (["GIF87a", "GIF89a"].includes(tag(0, 6)) && view.getUint16(6, true) && view.getUint16(8, true)) return "gif";
  if (tag(0, 4) === "RIFF" && tag(8, 4) === "WEBP" && ["VP8 ", "VP8L", "VP8X"].includes(tag(12, 4))) return "webp";

  if (tag(4, 4) !== "ftyp") return null;
  const end = view.getUint32(0);
  if (end < 16 || end > bytes.length || end % 4 !== 0) return null;
  const brands = [tag(8, 4)];
  for (let i = 16; i < Math.min(end, 512); i += 4) brands.push(tag(i, 4));
  if (brands.some((b) => ["avif", "avis"].includes(b))) return "avif";
  if (brands.some((b) => ["heic", "heix", "heim", "heis", "hevc", "hevx", "hevm", "hevs"].includes(b))) return "heic";
  if (brands.some((b) => ["mif1", "msf1"].includes(b))) return "heif";
  return null;
}

export function validateImage(bytes: Uint8Array, declared: string) {
  if (bytes.length === 0 || bytes.length > MAX_FILE_SIZE) return null;
  const ext = imageExtension(bytes);
  if (!ext) return null;
  const type = declared.trim().toLowerCase();
  const heifFamily = (type === "image/heif" || type === "image/heic") && (ext === "heic" || ext === "heif");
  if (type && type !== imageTypes[ext] && !(type === "image/jpg" && ext === "jpg") && !heifFamily) return null;
  return { ext, mime: imageTypes[ext] };
}

export function servingMime(key: string, storedType?: string) {
  const ext = key.split(".").pop();
  const expected = ext === "jpeg" ? "image/jpeg" : imageTypes[ext as Extension];
  const stored = storedType?.split(";")[0].trim().toLowerCase();
  if (!expected || !stored) return null;
  if (stored === expected || (stored === "image/jpg" && expected === "image/jpeg")) return expected;
  if ([expected, stored].every((type) => type === "image/heic" || type === "image/heif")) return stored;
  return null;
}
