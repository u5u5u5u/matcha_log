export interface AuthEmailEnv {
  APP_ENV?: string;
  EMAIL_FROM?: string;
  RESET_EMAIL_ALLOWLIST?: string;
  EMAIL?: { send(message: { from: string; to: string; subject: string; text: string }): Promise<unknown> };
}

export async function sendResetEmail(env: AuthEmailEnv, email: string, url: string) {
  // On staging only the designated test mailbox may receive a real message.
  if (env.APP_ENV !== "production" && email.toLowerCase() !== env.RESET_EMAIL_ALLOWLIST?.trim().toLowerCase()) return;
  try {
    if (!env.EMAIL || !env.EMAIL_FROM) throw new Error("Reset email delivery is not configured");
    await env.EMAIL.send({
      from: env.EMAIL_FROM,
      to: email,
      subject: "まちゃろぐ パスワード再設定",
      text: `パスワードを再設定するには、1時間以内に以下のリンクを開いてください。\n\n${url}\n\n心当たりがなければこのメールを破棄してください。`,
    });
  } catch {
    // Provider diagnostics may contain addresses and recovery links.
    console.error("Password reset email delivery failed");
    throw new Error("Password reset email delivery failed");
  }
}
