import { z } from "zod";
import { tasteAxes, TASTE_MAX } from "@/lib/taste";

const score = z.string().min(1).pipe(z.coerce.number<string>().int().min(1).max(TASTE_MAX)).optional();
const coordinate = (minimum: number, maximum: number) =>
  z.union([
    z.literal("").transform(() => null),
    z.string().trim().min(1).pipe(z.coerce.number<string>().finite().min(minimum).max(maximum)),
  ]);

const postInput = z.object({
  title: z.string().min(1).refine(v => !!v.trim()),
  category: z.enum(["SWEET", "DRINK"]),
  bitterness: score,
  richness: score,
  sweetness: score,
  shop: z.string(),
  shopLat: coordinate(-90, 90),
  shopLng: coordinate(-180, 180),
  comment: z.string(),
  urls: z.array(z.string().min(1)).min(1),
});

export type PostInput = z.infer<typeof postInput>;

export function parsePost(form: FormData, existingUrls: string[] = [], editing = false) {
  const existingCounts = new Map<string, number>();
  for (const url of existingUrls) existingCounts.set(url, (existingCounts.get(url) ?? 0) + 1);
  const galleryLimit = postInput.refine(data => {
    const { urls } = data;
    if (!editing && tasteAxes.some(({ key }) => data[key] === undefined)) return false;
    // Old galleries may already contain >3 images or multiple records for one URL.
    // Over the regular limit, only the owner's existing attachments can be retained.
    const added = new Set<string>();
    for (const url of urls) {
      const remaining = existingCounts.get(url);
      if (remaining) {
        existingCounts.set(url, remaining - 1);
      } else {
        if (urls.length > 3 || added.has(url) || existingCounts.has(url)) return false;
        added.add(url);
      }
    }
    return true;
  });
  return galleryLimit.safeParse({
    title: form.get("title"), category: form.get("category"),
    bitterness: form.get("bitterness") ?? undefined,
    richness: form.get("richness") ?? undefined,
    sweetness: form.get("sweetness") ?? undefined,
    shop: form.get("shop") ?? "", shopLat: form.get("shopLat") ?? "", shopLng: form.get("shopLng") ?? "",
    comment: form.get("comment") ?? "", urls: form.getAll("images[]"),
  });
}
