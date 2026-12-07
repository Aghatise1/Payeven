"use client";

import { useState } from "react";
import {
  Check,
  Copy,
  Eye,
  EyeSlash,
  Lightning,
  LockKey,
  LockKeyOpen,
  Trash,
} from "@phosphor-icons/react";
import { formatNgn, type VirtualSubCard } from "@payfair/shared";

interface VirtualCardTileProps {
  card: VirtualSubCard;
  busy: boolean;
  onFreezeAndSweep: (cardId: string) => void;
  onUnfreeze: (cardId: string) => void;
  onSimulateCharge: (card: VirtualSubCard) => void;
  onRequestDelete: (card: VirtualSubCard) => void;
}

export function VirtualCardTile({
  card,
  busy,
  onFreezeAndSweep,
  onUnfreeze,
  onSimulateCharge,
  onRequestDelete,
}: VirtualCardTileProps) {
  const [reveal, setReveal] = useState(false);
  const [copied, setCopied] = useState(false);

  const isFrozen = card.status === "FROZEN";
  const isIdle = card.status === "AT_RISK";

  const budgetPct = Math.min(
    100,
    Math.round(
      (card.allocatedBalanceNgn / Math.max(1, card.monthlyBudgetNgn)) * 100
    )
  );

  const shortDue = (() => {
    const d = new Date(`${card.nextBillingDate}T00:00:00`);
    return Number.isNaN(d.getTime())
      ? card.nextBillingDate
      : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  })();

  function handleCopyPan() {
    navigator.clipboard?.writeText(card.fullPseudoPan.replace(/\s+/g, ""));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  }

  return (
    <article
      className={`flex flex-col justify-between rounded-2xl border p-5 transition-[border-color,background-color,opacity] duration-200 ${
        isFrozen
          ? "border-dashed border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] opacity-85"
          : "border-[var(--pe-border-strong)] bg-[var(--pe-card)]"
      }`}
    >
      <div>
        {/* Card header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-mono text-[11px] text-[var(--pe-muted)] tabular-nums">
              Card {String(card.slotIndex).padStart(2, "0")} / 10
            </p>
            <h3 className="mt-1 truncate text-[15px] font-semibold tracking-tight text-[var(--pe-ink)]">
              {card.label}
            </h3>
          </div>

          <span
            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
              isFrozen
                ? "bg-[var(--pe-invert-bg)] text-[var(--pe-invert-ink)]"
                : isIdle
                  ? "border border-[var(--pe-ink)] text-[var(--pe-ink)]"
                  : "border border-[var(--pe-border-strong)] text-[var(--pe-muted)]"
            }`}
          >
            {isFrozen ? (
              <>
                <LockKey size={11} weight="bold" />
                <span>Frozen</span>
              </>
            ) : isIdle ? (
              <span>{card.activity.daysInactive}d idle</span>
            ) : (
              <span>Active</span>
            )}
          </span>
        </div>

        {/* Minimal chip + single-line card PAN */}
        <div className="mt-5 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <div
              aria-hidden="true"
              className="h-5 w-7 shrink-0 rounded border border-[var(--pe-border-strong)]"
            />
            <span className="truncate whitespace-nowrap font-mono text-[13px] tracking-[0.06em] text-[var(--pe-ink)] tabular-nums">
              {reveal ? card.fullPseudoPan : card.maskedPan}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={handleCopyPan}
              className="pe-press cursor-pointer rounded-md p-1.5 text-[var(--pe-muted)] hover:bg-[var(--pe-rail)] hover:text-[var(--pe-ink)]"
              aria-label="Copy card number"
              title="Copy card number"
            >
              {copied ? <Check size={14} weight="bold" /> : <Copy size={14} />}
            </button>
            <button
              type="button"
              onClick={() => setReveal((v) => !v)}
              className="pe-press cursor-pointer rounded-md p-1.5 text-[var(--pe-muted)] hover:bg-[var(--pe-rail)] hover:text-[var(--pe-ink)]"
              aria-label={reveal ? "Hide card number" : "Show card number"}
              title={reveal ? "Hide card number" : "Show card number"}
            >
              {reveal ? <EyeSlash size={14} /> : <Eye size={14} />}
            </button>
          </div>
        </div>

        {reveal && (
          <div className="mt-2 flex items-center gap-4 font-mono text-[11px] text-[var(--pe-muted)] tabular-nums">
            <span>EXP {card.expiry}</span>
            <span>CVV {card.cvv}</span>
          </div>
        )}

        {/* Balance + renewal row */}
        <div className="mt-5">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <p className="text-xs text-[var(--pe-muted)]">Balance</p>
              <p className="mt-0.5 font-mono text-lg font-semibold text-[var(--pe-ink)] tabular-nums">
                {formatNgn(card.allocatedBalanceNgn)}
              </p>
            </div>
            <div className="min-w-0 text-right">
              <p className="truncate text-xs text-[var(--pe-muted)]">
                {card.linkedService} ({card.activity.daysInactive}d idle)
              </p>
              <p className="mt-0.5 whitespace-nowrap font-mono text-xs text-[var(--pe-ink)] tabular-nums">
                {formatNgn(card.monthlyBudgetNgn)}/mo · {shortDue}
              </p>
            </div>
          </div>

          <div className="mt-3 h-[3px] w-full overflow-hidden rounded-full bg-[var(--pe-border)]">
            <div
              className="h-full rounded-full bg-[var(--pe-ink)] transition-[width] duration-200"
              style={{
                width: `${Math.max(card.allocatedBalanceNgn > 0 ? 5 : 0, budgetPct)}%`,
              }}
            />
          </div>
        </div>
      </div>

      {/* Single-line monochrome controls */}
      <div className="mt-5 flex items-center gap-2 border-t border-[var(--pe-border)] pt-3.5">
        {isFrozen ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => onUnfreeze(card.id)}
            className="pe-press inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--pe-border-strong)] px-2.5 py-1.5 text-xs font-medium text-[var(--pe-ink)] hover:bg-[var(--pe-rail)] disabled:opacity-50"
          >
            <LockKeyOpen size={13} weight="bold" />
            <span>Unfreeze</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => onFreezeAndSweep(card.id)}
            className="pe-press inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--pe-invert-bg)] px-2.5 py-1.5 text-xs font-semibold text-[var(--pe-invert-ink)] hover:opacity-90 disabled:opacity-50"
          >
            <LockKey size={13} weight="bold" />
            <span>Freeze &amp; Sweep</span>
          </button>
        )}

        <button
          type="button"
          disabled={busy}
          onClick={() => onSimulateCharge(card)}
          className="pe-press inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--pe-border-strong)] px-2.5 py-1.5 text-xs font-medium text-[var(--pe-ink)] hover:bg-[var(--pe-rail)] disabled:opacity-50"
        >
          <Lightning size={13} weight="bold" />
          <span>Test Charge</span>
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={() => onRequestDelete(card)}
          className="pe-press ml-auto cursor-pointer rounded-lg p-1.5 text-[var(--pe-muted)] hover:bg-[var(--pe-rail)] hover:text-[var(--pe-ink)] disabled:opacity-50"
          aria-label={`Delete ${card.label}`}
          title="Delete card"
        >
          <Trash size={14} />
        </button>
      </div>
    </article>
  );
}
