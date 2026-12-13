import { getCloudflareContext } from "@opennextjs/cloudflare";
import { importedMediaUrl } from "@/lib/mediaStore";
import { mediaKey } from "@/lib/storageUrl";

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const src = requestUrl.searchParams.get("url");
  if (!src) return new Response(null, { status: 400 });
  let media = src;
  if (!mediaKey(src)) {
    const { env } = await getCloudflareContext({ async: true });
    const mapped = await importedMediaUrl(env.DB, src);
    if (!mapped) return new Response(null, { status: 404 });
    media = mapped;
  }
  return Response.redirect(new URL(media, requestUrl.origin), 308);
}
