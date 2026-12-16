"use client";
import { X } from "lucide-react";
import React from "react";
import styles from "./index.module.scss";

type ModalProps = {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
};

export default function Modal({ isOpen, onClose, title, children }: ModalProps) {
  const ref = React.useRef<HTMLDialogElement>(null);
  React.useLayoutEffect(() => {
    const dialog = ref.current;
    if (!isOpen || !dialog) return;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.showModal();
    return () => {
      dialog.close();
      document.body.style.overflow = overflow;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <dialog ref={ref} aria-label={title} className={styles.overlay}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={onClose}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <button type="button" aria-label="閉じる" className={styles.closeButton} onClick={onClose}>
          <X size={24} strokeWidth={2} />
        </button>
        <div className={styles.content}>{children}</div>
      </div>
    </dialog>
  );
}
