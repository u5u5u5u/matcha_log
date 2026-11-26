import test from "node:test";
import assert from "node:assert/strict";
import { stagingGate } from "../src/lib/stagingGate";

test("staging blocks requests before secrets are provisioned and challenges invalid access", async () => {
  const req = new Request("https://example.test/posts");
  assert.equal((await stagingGate(req, { APP_ENV: "staging" }))?.status, 503);
  const secret = crypto.randomUUID();
  const env = { APP_ENV: "staging" as const, STAGING_PASSWORD: secret };
  assert.equal((await stagingGate(req, env))?.status, 401);
  assert.equal(await stagingGate(new Request(req, { headers: { authorization: "Basic " + btoa("staging:" + secret) } }), env), undefined);
});
