"use client";

import { Link2, MessageCircle, Share2, X } from "lucide-react";
import { useRef, useState } from "react";
import styles from "./ShareSheet.module.scss";

export default function ShareSheet({ title, id }: { title: string; id: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [url, setUrl] = useState("");
  const [status, setStatus] = useState<"idle" | "copied" | "manual" | "failed">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setStatus("copied");
    } catch {
      setStatus("manual");
    }
  }

  async function share() {
    setStatus("idle");
    try {
      await navigator.share({ title, url });
      dialog.current?.close();
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) setStatus("failed");
    }
  }

  return <>
    <button className={styles.trigger} type="button" aria-haspopup="dialog" onClick={() => {
      setStatus("idle");
      setUrl(new URL("/post/" + encodeURIComponent(id), location.origin).href);
      dialog.current?.showModal();
    }}>
      <Share2 size={19} aria-hidden />共有
    </button>
    <dialog ref={dialog} className={styles.sheet} aria-label="投稿を共有"
      onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className={styles.panel}>
        <div className={styles.heading}>
          <strong>投稿を共有</strong>
          <button type="button" aria-label="閉じる" onClick={() => dialog.current?.close()}><X aria-hidden /></button>
        </div>
        <a href={"https://line.me/R/share?text=" + encodeURIComponent(title + "\n" + url)}
          target="_blank" rel="noopener noreferrer">
          <MessageCircle color="#00873a" aria-hidden />LINEで送る
        </a>
        <button type="button" onClick={copy}><Link2 aria-hidden />リンクをコピー</button>
        {url && typeof navigator.share === "function" &&
          <button type="button" onClick={share}><Share2 aria-hidden />その他の共有</button>}
        <div role="status">
          {status === "copied" && "リンクをコピーしました"}
          {status === "failed" && "共有できませんでした。リンクをコピーして送れます。"}
          {status === "manual" && <label>リンクを選択してコピーしてください
            <input readOnly value={url} onFocus={event => event.target.select()} />
          </label>}
        </div>
      </div>
    </dialog>
  </>;
}
