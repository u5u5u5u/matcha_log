import { z } from "zod";

const score = z.coerce.number().int().min(1).max(10);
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
  urls: z.array(z.string().min(1)).min(1).max(3).refine(urls => new Set(urls).size === urls.length),
});

export type PostInput = z.infer<typeof postInput>;

export function parsePost(form: FormData) {
  return postInput.safeParse({
    title: form.get("title"), category: form.get("category"),
    bitterness: form.get("bitterness"), richness: form.get("richness"), sweetness: form.get("sweetness"),
    shop: form.get("shop") ?? "", shopLat: form.get("shopLat") ?? "", shopLng: form.get("shopLng") ?? "",
    comment: form.get("comment") ?? "", urls: form.getAll("images[]"),
  });
}
