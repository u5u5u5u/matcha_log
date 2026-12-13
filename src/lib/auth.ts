import { getCloudflareContext } from "@opennextjs/cloudflare";
import { headers } from "next/headers";
import { cache } from "react";
import { getDb } from "@/lib/db";
import { createAuth } from "./auth/factory";

export async function getAuth() {
  const { env, ctx } = await getCloudflareContext({ async: true });
  return createAuth(await getDb(), env, task => ctx.waitUntil(task));
}

export const getCurrentUser = cache(async () => {
  const requestHeaders = await headers();
  if (!requestHeaders.has("cookie")) return null;
  const auth = await getAuth();
  const session = await auth.api.getSession({
    headers: requestHeaders,
    query: { disableRefresh: true },
  });
  return session?.user ?? null;
});

export const getServerUser = getCurrentUser;
