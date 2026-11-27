import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { hash } from "bcryptjs";
import { drizzle } from "drizzle-orm/d1";
import { getPlatformProxy, unstable_splitSqlQuery } from "wrangler";
import { createAuth, type AuthEnv } from "../src/lib/auth/factory";
import { passwordMethods } from "../src/lib/auth/password";
import * as schema from "../src/lib/db/schema";

test("legacy verification rejects malformed and truncated passwords", async () => {
  const passwords = passwordMethods(() => assert.fail("invalid login requested an upgrade"));
  const prefix = "a".repeat(72);
  const legacy = await hash(prefix, 4);
  assert.equal(await passwords.verify({ hash: legacy, password: prefix + "b" }), false);
  assert.equal(await passwords.verify({ hash: "$2b$31$invalid", password: prefix }), false);
  assert.equal(await passwords.verify({ hash: legacy, password: "wrong" }), false);
});

test("Better Auth flows with disposable local D1 and an in-memory mailbox", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "matcha-auth-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const configPath = join(directory, "wrangler.json");
  await writeFile(configPath, JSON.stringify({
    name: "matcha-auth-test", compatibility_date: "2025-11-01",
    d1_databases: [{ binding: "DB", database_name: "auth-test", database_id: crypto.randomUUID() }],
  }));
  const platform = await getPlatformProxy<{ DB: D1Database }>({ configPath, persist: false });
  t.after(() => platform.dispose());
  const binding = platform.env.DB;
  for (const file of ["0001_domain.sql", "0002_auth.sql"]) {
    const statements = unstable_splitSqlQuery(await readFile(join("migrations", file), "utf8"));
    await binding.batch(statements.map(sql => binding.prepare(sql)));
  }
  const db = drizzle(binding, { schema });
  const testOrigin = "https://matcha.example";
  const mailbox: string[] = [];
  const email = "auth-fixture@example.test";
  // Keep D1 workerd traffic local while intercepting the outgoing delivery API.
  const originalFetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" || input instanceof URL ? new URL(input) : new URL(input.url);
    if (url.origin !== "https://api.resend.com") return originalFetch(input, init);
    assert.equal(url.pathname, "/emails");
    const message = JSON.parse(String(init?.body));
    assert.equal(message.to, email);
    assert.equal(message.from, "noreply@example.test");
    mailbox.push(message.text);
    return Response.json({ id: "fixture" });
  });
  const env: AuthEnv = {
    APP_ENV: "staging", BETTER_AUTH_URL: testOrigin,
    BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
    RESET_EMAIL_ALLOWLIST: email, EMAIL_FROM: "noreply@example.test",
    EMAIL_PROVIDER: "resend", RESEND_API_KEY: "fixture-only",
  };
  const request = async (path: string, body?: object, other: Record<string, string> = {}) =>
    createAuth(db, env).handler(new Request(testOrigin + "/api/auth/" + path, {
      method: body ? "POST" : "GET",
      headers: { "content-type": "application/json", origin: testOrigin, "cf-connecting-ip": "192.0.2.1", ...other },
      body: body ? JSON.stringify(body) : undefined,
    }));
  const password = randomBytes(24).toString("hex");
  const credentials = { email, password };
  const signup = await request("sign-up/email", { ...credentials, name: "テスト" });
  assert.equal(signup.status, 200);
  const sessionUserId = (value: unknown): string => {
    assert.ok(value && typeof value === "object" && "user" in value);
    const { user } = value;
    assert.ok(user && typeof user === "object" && "id" in user && typeof user.id === "string");
    return user.id;
  };
  const userId = sessionUserId(await signup.json());
  const profile = await binding.prepare("SELECT id, name FROM users WHERE id = ?").bind(userId).first();
  assert.equal(profile?.name, "テスト");
  await request("sign-up/email", { email: email.toUpperCase(), password, name: "Duplicate" });
  const count = await binding.prepare("SELECT count(*) AS n FROM auth_user").first("n");
  assert.equal(count, 1);

  const legacy = await hash(password, 4);
  await binding.prepare("UPDATE auth_account SET password = ? WHERE user_id = ?").bind(legacy, userId).run();
  assert.equal((await request("sign-in/email", { email, password: "incorrect" })).status, 401);
  const login = await request("sign-in/email", credentials);
  assert.equal(login.status, 200);
  const cookie = login.headers.getSetCookie()[0]?.split(";")[0];
  assert.ok(cookie?.startsWith("__Secure-better-auth.session_token="));
  assert.ok(/HttpOnly/i.test(login.headers.get("set-cookie") ?? ""));
  const current = await binding.prepare("SELECT password FROM auth_account WHERE user_id = ?").bind(userId).first<string>("password");
  assert.ok(current && !current.startsWith("$2"));
  const loggedIn = await request("get-session", undefined, { cookie });
  assert.equal(sessionUserId(await loggedIn.json()), userId);
  const csrf = await request("sign-out", {}, { cookie, origin: "https://untrusted.example" });
  assert.equal(csrf.status, 403);

  // Deliver only to the selected fixture mailbox. Unknown recipients get the same HTTP status.
  assert.equal((await request("request-password-reset", { email: "unknown@example.test" })).status, 200);
  assert.equal(mailbox.length, 0);
  assert.equal((await request("request-password-reset", { email })).status, 200);
  assert.equal(mailbox.length, 1);
  const link = new URL(mailbox[0].split("\n").find(line => line.startsWith("https://"))!);
  assert.equal(link.search, "");
  const token = new URLSearchParams(link.hash.slice(1)).get("token");
  assert.ok(token);
  const newPassword = randomBytes(24).toString("hex");
  assert.equal((await request("reset-password", { token, newPassword })).status, 200);
  assert.equal((await request("reset-password", { token, newPassword })).status, 400);
  assert.equal(await (await request("get-session", undefined, { cookie })).json(), null);
  assert.equal((await request("sign-in/email", credentials)).status, 401);
  const loggedBackIn = await request("sign-in/email", { email, password: newPassword });
  assert.equal(loggedBackIn.status, 200);
  const newCookie = loggedBackIn.headers.getSetCookie()[0].split(";")[0];
  assert.equal((await request("sign-out", {}, { cookie: newCookie })).status, 200);
  assert.equal(await (await request("get-session", undefined, { cookie: newCookie })).json(), null);

  // The sixth attempt from the same IP is blocked across independent auth instances.
  const ip = { "cf-connecting-ip": "192.0.2.2" };
  for (let i = 0; i < 5; i++) {
    assert.equal((await request("sign-in/email", credentials, ip)).status, 401);
  }
  assert.equal((await request("sign-in/email", credentials, ip)).status, 429);
});
