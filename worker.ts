// The OpenNext build generates this module before Wrangler bundles the entry point.
import openNext from "./.open-next/worker.js";
import { sweepMedia } from "./src/lib/mediaGc";
import { stagingGate } from "./src/lib/stagingGate";

const worker = {
  async fetch(request: Request, env: CloudflareEnv, ctx: ExecutionContext) {
    const gate = await stagingGate(request, env);
    if (gate) return gate;
    return openNext.fetch(request, env, ctx);
  },
  async scheduled(_event: ScheduledController, env: CloudflareEnv, ctx: ExecutionContext) {
    ctx.waitUntil(sweepMedia(env));
  },
};

export default worker;
