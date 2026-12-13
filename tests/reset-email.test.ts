import assert from "node:assert/strict";
import test from "node:test";
import { sendResetEmail } from "../src/lib/auth/email";

const fixture = {
  APP_ENV: "staging", EMAIL_PROVIDER: "resend", RESEND_API_KEY: "fixture-only",
  EMAIL_FROM: "sender@example.test", RESET_EMAIL_ALLOWLIST: "tester@example.test",
};
const link = "https://staging.example/reset-password/confirm#token=fixture";

test("staging Resend only submits the designated recipient to the HTTPS email endpoint", async t => {
  const fetcher = t.mock.method(globalThis, "fetch", async (input: string | URL, init: RequestInit) => {
    assert.equal(String(input), "https://api.resend.com/emails");
    assert.equal(init.method, "POST");
    assert.equal(init.redirect, "error");
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer fixture-only");
    const body = JSON.parse(String(init.body));
    assert.equal(body.from, fixture.EMAIL_FROM);
    assert.equal(body.to, fixture.RESET_EMAIL_ALLOWLIST);
    assert.ok(body.text.includes(link));
    return new Response(null, { status: 202 });
  });
  await sendResetEmail(fixture, "someone-else@example.test", link);
  assert.equal(fetcher.mock.callCount(), 0);
  await sendResetEmail(fixture, fixture.RESET_EMAIL_ALLOWLIST, link);
  assert.equal(fetcher.mock.callCount(), 1);
});

test("delivery failures expose only a generic error and never use another provider", async t => {
  const fetcher = t.mock.method(globalThis, "fetch", async () => new Response("private provider diagnostics", { status: 403 }));
  const logger = t.mock.method(console, "error", () => {});
  let cfSent = false;
  const env = { ...fixture, EMAIL: { send: async () => { cfSent = true; } } };
  for (const value of [env, { ...env, EMAIL_PROVIDER: "invalid" }, { ...env, RESEND_API_KEY: undefined }]) {
    await assert.rejects(sendResetEmail(value, fixture.RESET_EMAIL_ALLOWLIST, link),
      { message: "Password reset email delivery failed" });
  }
  assert.equal(fetcher.mock.callCount(), 1);
  assert.equal(cfSent, false);
  for (const call of logger.mock.calls) assert.deepEqual(call.arguments, ["Password reset email delivery failed"]);
});

test("default Cloudflare delivery remains supported and allowlist gates preview only", async () => {
  const recipients: string[] = [];
  const env = { APP_ENV: "production", EMAIL_FROM: fixture.EMAIL_FROM,
    EMAIL: { send: async (msg: { to: string }) => { recipients.push(msg.to); } } };
  await sendResetEmail(env, "other@example.test", link);
  await sendResetEmail({ ...env, APP_ENV: "staging", RESET_EMAIL_ALLOWLIST: fixture.RESET_EMAIL_ALLOWLIST },
    "different@example.test", link);
  assert.deepEqual(recipients, ["other@example.test"]);
});
