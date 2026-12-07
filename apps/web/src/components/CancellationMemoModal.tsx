"use client";

import { useEffect, useState } from "react";
import { Sparkle, X } from "@phosphor-icons/react";
import { formatNgn, type VirtualSubCard } from "@payfair/shared";

interface CancellationMemoModalProps {
  open: boolean;
  card: VirtualSubCard | null;
  actionLabel?: string;
  busy: boolean;
  onClose: () => void;
  onConfirm: (memo: string) => Promise<void>;
}

const QUICK_REASONS = [
  "Free trial ending before debit",
  "Switched to cheaper alternative",
  "Rarely used this month",
  "Paused to sweep balance to Yield",
];

export function CancellationMemoModal({
  open,
  card,
  actionLabel = "Cancel plan & sweep to Yield",
  busy,
  onClose,
  onConfirm,
}: CancellationMemoModalProps) {
  const [memo, setMemo] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setMemo("");
      setError(null);
      return;
    }
    if (card?.isFreeTrial) {
      setMemo(
        `Canceling ${card.trialDaysTotal ?? 7}-day free trial before ${formatNgn(card.monthlyBudgetNgn)} debits`
      );
    } else {
      setMemo("");
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, card, onClose]);

  if (!open || !card) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (memo.trim().length < 4) {
      setError("Please enter a short cancellation memo (at least 4 characters) for your receipt.");
      return;
    }
    setError(null);
    await onConfirm(memo.trim());
    onClose();
  }

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="memo-modal-title"
        className="pe-modal w-full max-w-lg rounded-2xl border border-[var(--pe-border-strong)] bg-[var(--pe-card)] p-6 text-[var(--pe-ink)]"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="memo-modal-title" className="text-lg font-semibold tracking-tight">
              Cancellation memo for {card.label}
            </h2>
            <p className="mt-1 text-xs text-[var(--pe-muted)]">
              Every canceled plan logs a memo onto your downloadable PayEven
              transaction receipt.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close memo dialog"
            className="pe-press cursor-pointer rounded-lg p-1.5 text-[var(--pe-muted)] hover:bg-[var(--pe-subtle)] hover:text-[var(--pe-ink)]"
          >
            <X size={18} />
          </button>
        </div>

        {/* Cheaper Alternative Highlight */}
        {card.cheaperAlternative && (
          <div className="mt-4 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] p-3.5 text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-[var(--pe-accent)]">
              <Sparkle size={14} weight="fill" />
              <span>Cheaper alternative spotted</span>
            </div>
            <p className="mt-1 font-medium text-[var(--pe-ink)]">
              {card.cheaperAlternative.name} (
              {card.cheaperAlternative.monthlyPriceNgn === 0
                ? "Free"
                : `${formatNgn(card.cheaperAlternative.monthlyPriceNgn)}/mo`}
              ) — saves{" "}
              <span className="font-mono font-semibold tabular-nums">
                {formatNgn(card.cheaperAlternative.annualSavingsNgn)}/yr
              </span>
            </p>
            <p className="mt-0.5 text-[var(--pe-muted)]">
              {card.cheaperAlternative.note}
            </p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div className="flex flex-wrap gap-1.5">
            {QUICK_REASONS.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => {
                  setMemo(r);
                  setError(null);
                }}
                className="pe-press cursor-pointer rounded-full border border-[var(--pe-border-strong)] px-2.5 py-1 text-[11px] text-[var(--pe-muted)] hover:border-[var(--pe-accent)] hover:text-[var(--pe-ink)]"
              >
                {r}
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="cancel-memo-input" className="text-xs font-medium">
              Memo (required)
            </label>
            <textarea
              id="cancel-memo-input"
              rows={3}
              required
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="Why are you canceling or freezing this subscription?"
              className="rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-bg)] p-3 text-xs leading-relaxed outline-none"
            />
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-lg border border-[var(--pe-accent)] bg-[var(--pe-accent-soft)] px-3 py-2 text-xs font-medium"
            >
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 border-t border-[var(--pe-border)] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="pe-press cursor-pointer rounded-lg border border-[var(--pe-border-strong)] px-4 py-2 text-xs font-medium hover:bg-[var(--pe-subtle)]"
            >
              Keep active
            </button>
            <button
              type="submit"
              disabled={busy}
              className="pe-press cursor-pointer rounded-lg bg-[var(--pe-accent)] px-4 py-2 text-xs font-semibold text-[var(--pe-accent-ink)] hover:opacity-90 disabled:opacity-50"
            >
              {busy ? "Settling..." : actionLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
