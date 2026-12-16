"use client";

import { LogOut } from "lucide-react";
import { authClient } from "@/lib/auth/client";
import { useState } from "react";
import { Button } from "../button";
import Modal from "../Modal";
import styles from "./index.module.scss"; // Assuming you have some styles defined

export default function LogoutButton() {
  const [isModalOpen, setIsModalOpen] = useState(false);

  const [error, setError] = useState(false);

  const handleLogout = async () => {
    try {
      const result = await authClient.signOut();
      if (result.error) setError(true);
      else window.location.href = "/login";
    } catch {
      setError(true);
    }
  };

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        aria-label="ログアウト"
        onClick={() => setIsModalOpen(true)}
      >
        <LogOut strokeWidth={3} />
      </Button>

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="ログアウト確認"
      >
        <div className={styles.modalContent}>
          <h3>ログアウトしますか？</h3>
          {error && <p role="alert">ログアウトできませんでした。もう一度お試しください。</p>}
          <div className={styles.buttonGroup}>
            <Button
              type="button"
              onClick={handleLogout}
              className={styles.logoutButton}
            >
              ログアウト
            </Button>
            <Button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className={styles.cancelButton}
            >
              キャンセル
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
