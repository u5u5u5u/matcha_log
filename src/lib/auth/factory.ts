import { betterAuth } from "better-auth/minimal";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { and, eq } from "drizzle-orm";
import type { getDb } from "@/lib/db";
import { sendResetEmail, type AuthEmailEnv } from "./email";
import { passwordMethods, type PasswordUpgrade } from "./password";
import * as tables from "./schema";

export interface AuthEnv extends AuthEmailEnv {
  BETTER_AUTH_URL?: string;
  BETTER_AUTH_SECRET?: string;
}

// Request scoped. The verified legacy digest is held only until session creation.
export function createAuth(
  db: Awaited<ReturnType<typeof getDb>>,
  env: AuthEnv,
  waitUntil?: (task: Promise<unknown>) => void,
) {
  const { BETTER_AUTH_URL: baseURL, BETTER_AUTH_SECRET: secret } = env;
  if (!baseURL || !secret || secret.length < 32) throw new Error("Authentication is not configured");
  const url = new URL(baseURL);
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(loopback && url.protocol === "http:")) {
    throw new Error("Authentication origin requires HTTPS");
  }
  let upgrade: PasswordUpgrade | undefined;
  return betterAuth({
    baseURL: url.origin,
    secret,
    trustedOrigins: [url.origin],
    database: drizzleAdapter(db, { provider: "sqlite", schema: tables }),
    advanced: {
      disableOriginCheck: false,
      backgroundTasks: waitUntil ? { handler: waitUntil } : undefined,
      useSecureCookies: url.protocol === "https:",
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
      database: { generateId: () => crypto.randomUUID() },
    },
    // Drizzle errors may include bound parameters. Keep provider details out of logs.
    logger: { disabled: true },
    verification: { storeIdentifier: "hashed" },
    emailAndPassword: {
      enabled: true,
      autoSignIn: false,
      minPasswordLength: 8,
      maxPasswordLength: 256,
      password: passwordMethods((pending) => { upgrade = pending; }),
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: ({ user, token }) => {
        // A fragment keeps the bearer token out of HTTP access logs and referrers.
        const link = new URL("/reset-password/confirm", url.origin);
        link.hash = new URLSearchParams({ token }).toString();
        return sendResetEmail(env, user.email, link.href);
      },
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/sign-up/email": { window: 60, max: 3 },
        "/request-password-reset": { window: 300, max: 3 },
        "/reset-password": { window: 60, max: 5 },
      },
    },
    databaseHooks: {
      user: { create: { before: async (user) => {
        const name = user.name.trim();
        if (!name || name.length > 160) return false;
        return { data: { ...user, name, image: null } };
      } } },
      session: { create: { before: async (session) => {
        if (!upgrade) return;
        const { previous, replacement } = upgrade;
        upgrade = undefined;
        const updated = await db.update(tables.account)
          .set({ password: replacement, updatedAt: new Date() })
          .where(and(eq(tables.account.userId, session.userId),
                     eq(tables.account.providerId, "credential"),
                     eq(tables.account.password, previous)))
          .returning({ id: tables.account.id });
        // A concurrent reset/login changed this credential. Require a fresh login.
        if (updated.length !== 1) return false;
      } } },
    },
  });
}
