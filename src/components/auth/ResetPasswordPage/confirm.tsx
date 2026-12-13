"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Input } from "../../util/input";
import { Button } from "../../util/button";
import Link from "next/link";
import styles from "./index.module.scss";
import { z } from "zod";
import { authClient } from "@/lib/auth/client";

const schema = z
  .object({
    password: z.string().min(8, { message: "8文字以上で入力してください" }),
    confirmPassword: z
      .string()
      .min(8, { message: "8文字以上で入力してください" }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "パスワードが一致しません",
    path: ["confirmPassword"],
  });

type FormData = z.infer<typeof schema>;

export default function ResetPasswordConfirmPage() {
  const [form, setForm] = useState<FormData>({
    password: "",
    confirmPassword: "",
  });
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [token, setToken] = useState<string | null>();
  useEffect(() => {
    const link = new URL(window.location.href);
    const received = new URLSearchParams(link.hash.slice(1)).get("token");
    if (received) {
      setToken(received);
      link.hash = "";
      window.history.replaceState(window.history.state, "", link);
    } else {
      setToken(previous => previous ?? null);
    }
  }, []);
  const router = useRouter();

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm({ ...form, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const result = schema.safeParse(form);
    if (!result.success) {
      setError(result.error.issues[0].message);
      return;
    }

    if (!token) return;
    setLoading(true);
    try {
      const { error: updateError } = await authClient.resetPassword({
        newPassword: result.data.password, token,
      });

      if (updateError) {
        setError(
          "パスワードの更新に失敗しました。リセットリンクの有効期限が切れている可能性があります。",
        );
      } else {
        setSuccess(
          "パスワードが正常に更新されました。ログインページに移動します。",
        );
        setTimeout(() => router.push("/login"), 2000);
      }
    } catch {
      setError("通信エラーが発生しました");
    } finally {
      setLoading(false);
    }
  };

  if (token === undefined) return <div className={styles.container}>読み込み中...</div>;
  if (!token) {
    return (
      <div className={styles.container}>
        <div className={styles.title}>リンクが無効です</div>
        <p className={styles.description}>
          <Link href="/reset-password">パスワード再設定をもう一度リクエストしてください。</Link>
        </p>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <div className={styles.title}>新しいパスワードを設定</div>
      <div className={styles.description}>
        新しいパスワードを入力してください。
      </div>
      <form className={styles.form} onSubmit={handleSubmit}>
        <div className={styles.field}>
          <label htmlFor="password">新しいパスワード</label>
          <Input
            id="password"
            name="password"
            type="password"
            value={form.password}
            onChange={handleChange}
            autoComplete="new-password"
            required
          />
        </div>
        <div className={styles.field}>
          <label htmlFor="confirmPassword">パスワード確認</label>
          <Input
            id="confirmPassword"
            name="confirmPassword"
            type="password"
            value={form.confirmPassword}
            onChange={handleChange}
            autoComplete="new-password"
            required
          />
        </div>
        {error && <div className={styles.error}>{error}</div>}
        {success && <div className={styles.success}>{success}</div>}
        <Button
          className={styles.button}
          type="submit"
          disabled={loading || !!success}
        >
          {loading ? "更新中..." : "パスワードを更新"}
        </Button>
      </form>
      <div className={styles.links}>
        <Link href="/login" className={styles.link}>
          ログインページに戻る
        </Link>
      </div>
    </div>
  );
}
