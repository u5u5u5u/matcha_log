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
    const trigger = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.showModal();
    return () => {
      dialog.close();
      document.body.style.overflow = overflow;
      if (trigger instanceof HTMLElement) trigger.focus({ preventScroll: true });
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <dialog ref={ref} aria-label={title} className={styles.overlay}
      onKeyDown={event => {
        if (event.key !== "Tab") return;
        const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(
          'button, a[href], input, select, textarea, [tabindex]',
        )).filter(el => el.tabIndex >= 0 && !el.matches(":disabled") && el.getClientRects().length);
        const first = items[0];
        const last = items.at(-1);
        if (first && last && document.activeElement === (event.shiftKey ? first : last)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        }
      }}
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
