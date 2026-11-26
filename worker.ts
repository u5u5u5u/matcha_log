// The OpenNext build generates this module before Wrangler bundles the entry point.
import openNext from "./.open-next/worker.js";
import { sweepMedia } from "./src/lib/mediaGc";
import { privateStagingResponse, stagingGate, stagingStaticAsset } from "./src/lib/stagingGate";

const worker = {
  async fetch(request: Request, env: CloudflareEnv, ctx: ExecutionContext) {
    const gate = await stagingGate(request, env);
    if (gate) return gate;
    if (env.APP_ENV !== "staging") return openNext.fetch(request, env, ctx);
    const upstream = new Request(request);
    upstream.headers.delete("Authorization");
    const asset = await stagingStaticAsset(upstream, env.ASSETS);
    return privateStagingResponse(asset ?? await openNext.fetch(upstream, env, ctx));
  },
  async scheduled(_event: ScheduledController, env: CloudflareEnv, ctx: ExecutionContext) {
    ctx.waitUntil(sweepMedia(env));
  },
};

export default worker;
