"use client";

import { useEffect, useState } from "react";
import {
  ArrowSquareOut,
  Check,
  CheckCircle,
  Copy,
  DownloadSimple,
  Printer,
  Prohibit,
  Receipt as ReceiptIcon,
  Sparkle,
  X,
} from "@phosphor-icons/react";
import {
  formatNgn,
  type CheaperAlternative,
  type LedgerTransaction,
  type VaultAccount,
} from "@payfair/shared";
import { PayEvenMark } from "./Navbar";

interface ReceiptModalProps {
  open: boolean;
  transaction: LedgerTransaction | null;
  vault: VaultAccount;
  onClose: () => void;
}

function kindLabel(kind: LedgerTransaction["kind"]): string {
  switch (kind) {
    case "YIELD_SWEEP":
      return "Plan Cancellation & Yield Sweep";
    case "TASK_BATCH_PAYOUT":
      return "Bill payment";
    case "CARD_CHARGE":
      return "Virtual Card Settlement";
    case "CARD_CHARGE_BLOCKED":
      return "Blocked Renewal Attempt";
    case "CARD_ALLOCATE":
      return "Sub-Card Allocation";
    case "VAULT_FUND":
      return "Main Vault Deposit";
    case "TURBO_AGREEMENT_ANCHOR":
      return "Turbo Autonomy Policy Anchor";
    case "KILL_SWITCH_REVOKE":
      return "Kill Switch Policy Revocation";
    default:
      return "PayEven Ledger Entry";
  }
}

export function ReceiptModal({
  open,
  transaction,
  vault,
  onClose,
}: ReceiptModalProps) {
  const [copiedId, setCopiedId] = useState(false);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open || !transaction) return null;

  const meta = (transaction.metadata ?? {}) as Record<string, unknown>;
  const receiptId =
    typeof meta.receiptId === "string" && meta.receiptId.length > 0
      ? meta.receiptId
      : `PE-REC-${transaction.id.slice(0, 8).toUpperCase()}`;

  const cancellationMemo =
    typeof meta.cancellationMemo === "string" &&
    meta.cancellationMemo.trim().length > 0
      ? meta.cancellationMemo.trim()
      : null;

  const cardLabel =
    typeof meta.cardLabel === "string" ? meta.cardLabel : null;
  const linkedService =
    typeof meta.linkedService === "string" ? meta.linkedService : null;
  const cardLast4 =
    typeof meta.cardLast4 === "string" ? meta.cardLast4 : null;
  const recipientCount =
    typeof meta.recipientCount === "number" ? meta.recipientCount : null;
  const cheaperAlternative =
    meta.cheaperAlternative &&
    typeof meta.cheaperAlternative === "object" &&
    "name" in meta.cheaperAlternative
      ? (meta.cheaperAlternative as CheaperAlternative)
      : null;

  const isBlocked = transaction.status === "BLOCKED";

  function handleDownloadJson() {
    if (!transaction) return;
    const payload = {
      receiptId,
      issuer: "PayEven Autonomous Treasury",
      accountHolder: vault.displayName,
      stellarVault: vault.stellarPublicKey,
      yieldVault: vault.yieldVaultPublicKey,
      transaction: {
        id: transaction.id,
        type: kindLabel(transaction.kind),
        title: transaction.title,
        status: transaction.status,
        amountNgn: transaction.amountNgn,
        amountXlm: transaction.amountXlm,
        tag: transaction.tag,
        createdAt: transaction.createdAt,
        stellarTxHash: transaction.stellarTxHash,
        stellarExplorerUrl: transaction.stellarExplorerUrl,
      },
      details: {
        cardLabel,
        linkedService,
        cardLast4,
        recipientCount,
        recipients: meta.recipientSummary,
        cancellationMemo,
        cheaperAlternative,
      },
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${receiptId.toLowerCase()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="receipt-modal-title"
        className="pe-modal max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[var(--pe-border-strong)] bg-[var(--pe-card)] text-[var(--pe-ink)]"
      >
        {/* Top Receipt Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--pe-border)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <PayEvenMark />
            <div>
              <h2
                id="receipt-modal-title"
                className="text-sm font-semibold tracking-tight"
              >
                PayEven Transaction Receipt
              </h2>
              <p className="font-mono text-[11px] text-[var(--pe-muted)]">
                {receiptId}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close receipt"
            className="no-print pe-press cursor-pointer rounded-lg p-1.5 text-[var(--pe-muted)] hover:bg-[var(--pe-subtle)] hover:text-[var(--pe-ink)]"
          >
            <X size={18} />
          </button>
        </div>

        {/* Receipt Body */}
        <div className="space-y-3.5 p-5">
          {/* Amount & Status Hero */}
          <div className="rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-4 text-center">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--pe-border-strong)] bg-[var(--pe-card)] px-3 py-1 text-[11px] font-semibold">
              {isBlocked ? (
                <Prohibit size={13} weight="bold" className="text-[var(--pe-accent)]" />
              ) : (
                <CheckCircle size={13} weight="fill" className="text-[var(--pe-accent)]" />
              )}
              <span>
                {isBlocked
                  ? "Blocked by PayEven Guard"
                  : transaction.status === "SETTLED"
                    ? "Settled"
                    : "Simulation · No funds sent"}
              </span>
            </div>

            <p className="mt-2 font-mono text-2xl font-semibold tracking-tight tabular-nums">
              {transaction.amountNgn > 0
                ? formatNgn(transaction.amountNgn)
                : "Policy Action"}
            </p>
            {transaction.status === "SETTLED" && transaction.stellarTxHash && transaction.amountXlm > 0 && (
              <p className="mt-1 font-mono text-xs text-[var(--pe-muted)] tabular-nums">
                &asymp; {transaction.amountXlm.toFixed(4)} XLM on Stellar Testnet
              </p>
            )}
            <p className="mt-2 text-xs font-medium text-[var(--pe-ink)]">
              {transaction.title}
            </p>
            {Array.isArray(meta.recipientSummary) && <ul className="mt-2 text-left text-sm">
              {meta.recipientSummary.map((line,i)=><li key={i} className="break-words">{String(line)}</li>)}
            </ul>}
          </div>

          {/* Cancellation Memo Callout */}
          {cancellationMemo && (
            <div className="rounded-xl border border-[var(--pe-accent)] bg-[var(--pe-accent-soft)] px-3.5 py-2.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--pe-accent)]">
                <ReceiptIcon size={14} weight="bold" />
                <span>Cancellation memo</span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[var(--pe-ink)]">
                &ldquo;{cancellationMemo}&rdquo;
              </p>
            </div>
          )}

          {/* Cheaper Alternative Recommendation */}
          {cheaperAlternative && (
            <div className="rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3.5 py-2.5 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-[var(--pe-accent)]">
                <Sparkle size={14} weight="fill" />
                <span>Suggested cheaper swap</span>
              </div>
              <p className="mt-1 font-medium">
                {cheaperAlternative.name} (
                {cheaperAlternative.monthlyPriceNgn === 0
                  ? "Free"
                  : `${formatNgn(cheaperAlternative.monthlyPriceNgn)}/mo`}
                ) &middot; saves{" "}
                <span className="font-mono font-semibold tabular-nums">
                  {formatNgn(cheaperAlternative.annualSavingsNgn)}/yr
                </span>
              </p>
              <p className="mt-0.5 text-[var(--pe-muted)]">
                {cheaperAlternative.note}
              </p>
            </div>
          )}

          {/* Line-Item Breakdown */}
          <dl className="divide-y divide-[var(--pe-border)] border-y border-[var(--pe-border)] text-xs">
            <div className="flex items-center justify-between gap-4 py-1.5">
              <dt className="text-[var(--pe-muted)]">Transaction type</dt>
              <dd className="text-right font-medium">
                {kindLabel(transaction.kind)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-1.5">
              <dt className="text-[var(--pe-muted)]">Account holder</dt>
              <dd className="text-right font-medium">{vault.displayName}</dd>
            </div>
            {(cardLabel || linkedService) && (
              <div className="flex items-center justify-between gap-4 py-1.5">
                <dt className="text-[var(--pe-muted)]">Card / Service</dt>
                <dd className="text-right font-medium">
                  {cardLabel ?? linkedService}
                  {cardLast4 ? ` (•••• ${cardLast4})` : ""}
                </dd>
              </div>
            )}
            {recipientCount !== null && (
              <div className="flex items-center justify-between gap-4 py-1.5">
                <dt className="text-[var(--pe-muted)]">Recipients</dt>
                <dd className="text-right font-mono tabular-nums">
                  {recipientCount}
                </dd>
              </div>
            )}
            <div className="flex items-center justify-between gap-4 py-1.5">
              <dt className="text-[var(--pe-muted)]">Category</dt>
              <dd className="text-right font-medium">{transaction.tag}</dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-1.5">
              <dt className="text-[var(--pe-muted)]">Timestamp</dt>
              <dd className="text-right font-mono tabular-nums">
                {new Date(transaction.createdAt).toLocaleString()}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-1.5">
              <dt className="text-[var(--pe-muted)]">Vault address</dt>
              <dd className="text-right font-mono text-[11px]">
                {vault.stellarPublicKey
                  ? vault.stellarPublicKey.slice(0, 8) + "…" + vault.stellarPublicKey.slice(-6)
                  : "No linked address"}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-1.5">
              <dt className="text-[var(--pe-muted)]">Stellar settlement</dt>
              <dd className="text-right font-mono text-[11px]">
                {transaction.stellarExplorerUrl && transaction.stellarTxHash ? (
                  <a
                    href={transaction.stellarExplorerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[var(--pe-accent)] hover:underline"
                  >
                    <span>
                      {transaction.stellarTxHash.slice(0, 10)}...
                      {transaction.stellarTxHash.slice(-6)}
                    </span>
                    <ArrowSquareOut size={12} />
                  </a>
                ) : (
                  <span className="text-[var(--pe-muted)]">Local ledger</span>
                )}
              </dd>
            </div>
          </dl>

          {/* Actions */}
          <div className="no-print flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(
                  transaction.stellarTxHash
                    ? `${receiptId} | TX: ${transaction.stellarTxHash}`
                    : receiptId
                );
                setCopiedId(true);
                window.setTimeout(() => setCopiedId(false), 1500);
              }}
              className="pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--pe-border-strong)] px-3 py-2 text-xs font-medium hover:bg-[var(--pe-subtle)]"
            >
              {copiedId ? <Check size={14} /> : <Copy size={14} />}
              <span>{copiedId ? "Copied" : "Copy ID"}</span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadJson}
                className="pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--pe-border-strong)] px-3.5 py-2 text-xs font-medium hover:bg-[var(--pe-subtle)]"
              >
                <DownloadSimple size={14} />
                <span>Download</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--pe-accent)] px-4 py-2 text-xs font-semibold text-[var(--pe-accent-ink)] hover:opacity-90"
              >
                <Printer size={14} weight="bold" />
                <span>Print receipt</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
