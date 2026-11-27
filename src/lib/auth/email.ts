export interface AuthEmailEnv {
  APP_ENV?: string;
  EMAIL_FROM?: string;
  RESET_EMAIL_ALLOWLIST?: string;
  EMAIL_PROVIDER?: string;
  RESEND_API_KEY?: string;
  EMAIL?: { send(message: { from: string; to: string; subject: string; text: string }): Promise<unknown> };
}

export async function sendResetEmail(env: AuthEmailEnv, email: string, url: string) {
  if (env.APP_ENV !== "production" && email.toLowerCase() !== env.RESET_EMAIL_ALLOWLIST?.trim().toLowerCase()) return;
  try {
    if (!env.EMAIL_FROM) throw new Error("Reset email sender is missing");
    const message = {
      from: env.EMAIL_FROM,
      to: email,
      subject: "まちゃろぐ パスワード再設定",
      text: `パスワードを再設定するには、1時間以内に以下のリンクを開いてください。\n\n${url}\n\n心当たりがなければこのメールを破棄してください。`,
    };
    const provider = env.EMAIL_PROVIDER ?? "cloudflare";
    if (provider === "resend") {
      if (!env.RESEND_API_KEY) throw new Error("Resend sender is missing");
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify(message),
        redirect: "error",
      });
      if (!response.ok) throw new Error("Resend rejected the email");
      return;
    }
    if (provider !== "cloudflare" || !env.EMAIL) throw new Error("Invalid email delivery configuration");
    await env.EMAIL.send(message);
  } catch {
    // Provider diagnostics can include addresses and recovery links.
    console.error("Password reset email delivery failed");
    throw new Error("Password reset email delivery failed");
  }
}
