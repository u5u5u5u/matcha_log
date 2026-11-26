// Resolve the read-only SDK from the main checkout or an isolated installation.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const sdk = createRequire(resolve(process.env.MATCHA_BLOB_SDK_DIR || process.cwd(), 'package.json'));
async function run() {
  const { list } = sdk('@vercel/blob');
  let cursor;
  do {
    const page = await list({ token: process.env.MATCHA_BLOB_TOKEN, limit: 500, cursor });
    for (const { url, pathname, size, uploadedAt, etag } of page.blobs) {
      console.log(JSON.stringify({ url, pathname, size, uploadedAt, etag }));
    }
    if (page.hasMore && (!page.cursor || page.cursor === cursor)) throw Error();
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
}
run().catch(() => { console.error('Blob inventory failed'); process.exitCode = 1; });
