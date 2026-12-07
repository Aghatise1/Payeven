"use client";

import { useEffect } from "react";
import { X } from "@phosphor-icons/react";

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel,
  busy = false,
  onCancel,
  onConfirm,
}: ConfirmModalProps) {
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onCancel();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-modal-title"
        className="pe-modal w-full max-w-md rounded-2xl border border-[var(--pe-border-strong)] bg-[var(--pe-card)] p-6 text-[var(--pe-ink)]"
      >
        <div className="flex items-start justify-between gap-4">
          <h2 id="confirm-modal-title" className="text-base font-semibold">
            {title}
          </h2>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close confirmation"
            className="pe-press cursor-pointer rounded-md p-1 text-[var(--pe-muted)] hover:bg-[var(--pe-rail)] hover:text-[var(--pe-ink)]"
          >
            <X size={16} />
          </button>
        </div>

        <p className="mt-2.5 text-sm leading-relaxed text-[var(--pe-muted)]">
          {description}
        </p>

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="pe-press cursor-pointer rounded-lg border border-[var(--pe-border-strong)] px-4 py-2 text-xs font-medium text-[var(--pe-ink)] hover:bg-[var(--pe-rail)] disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className="pe-press cursor-pointer rounded-lg bg-[var(--pe-invert-bg)] px-4 py-2 text-xs font-semibold text-[var(--pe-invert-ink)] hover:opacity-90 disabled:opacity-50"
          >
            {busy ? "Working..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
