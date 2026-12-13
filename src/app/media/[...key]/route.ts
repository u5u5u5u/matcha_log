import { getCloudflareContext } from "@opennextjs/cloudflare";
import { readMedia } from "@/lib/mediaStore";

type RouteContext = { params: Promise<{ key: string[] }> };

async function serve(request: Request, context: RouteContext) {
  const { key } = await context.params;
  const { env } = await getCloudflareContext({ async: true });
  return readMedia(env, request, `/media/${key.join("/")}`);
}

export { serve as GET, serve as HEAD };
