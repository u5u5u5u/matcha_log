import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// Application data is read per request. Static assets are served by Workers Assets.
export default defineCloudflareConfig();
