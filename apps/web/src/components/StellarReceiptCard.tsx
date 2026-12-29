"use client";

import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { ArrowSquareOut, Check, Clock, Copy, X } from "@phosphor-icons/react";
import { stellarExplorerTxUrl } from "@payfair/shared";

import type { ParsedStellarReceipt } from "../lib/stellarReceipt";
export {parseStellarReceiptMessage} from "../lib/stellarReceipt";

export function StellarReceiptCard({ receipt }: { receipt: ParsedStellarReceipt }) {
  const reduceMotion = useReducedMotion();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  async function copyValue(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1800);
    } catch {
      setCopiedKey(null);
    }
  }

  const isConfirmed = receipt.status === "confirmed";
  const isFailed = receipt.status === "failed";
  const explorerUrl = stellarExplorerTxUrl(receipt.txHash);

  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, y: 6, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
      className="w-full space-y-3 rounded-2xl border border-[var(--pe-border-strong)] bg-[var(--pe-card)] p-4 text-xs text-[var(--pe-ink)] shadow-sm"
    >
      {/* Header with animated status seal */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <motion.div
            initial={reduceMotion ? false : { scale: 0.5, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: "spring", stiffness: 380, damping: 24, delay: 0.05 }}
            className={`grid size-9 shrink-0 place-items-center rounded-full ${
              isConfirmed
                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                : isFailed
                  ? "bg-red-500/15 text-red-600 dark:text-red-400"
                  : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
            }`}
          >
            {isConfirmed ? (
              <Check size={18} weight="bold" />
            ) : isFailed ? (
              <X size={18} weight="bold" />
            ) : (
              <Clock size={18} weight="bold" />
            )}
          </motion.div>
          <div className="min-w-0">
            <p className="font-semibold text-[var(--pe-ink)]">{receipt.title}</p>
            <p className="text-[11px] text-[var(--pe-muted)]">
              {receipt.isSwap
                ? "Stellar Testnet DEX swap"
                : receipt.recipients.length > 1
                  ? `Atomic batch · ${receipt.recipients.length} recipients`
                  : "Single Stellar Testnet transfer"}
            </p>
          </div>
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
            isConfirmed
              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
              : isFailed
                ? "bg-red-500/15 text-red-700 dark:text-red-300"
                : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
          }`}
        >
          {receipt.status}
        </span>
      </div>

      {/* Hero amount */}
      {receipt.isSwap && receipt.swapSummary ? (
        <p className="rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] px-3 py-2.5 text-sm font-semibold text-[var(--pe-ink)]">
          {receipt.swapSummary}
        </p>
      ) : (
        <div className="rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] px-3.5 py-2.5">
          <p className="text-[11px] text-[var(--pe-muted)]">Total sent</p>
          <p className="mt-0.5 font-mono text-xl font-semibold tracking-tight text-[var(--pe-ink)]">
            {receipt.totalAmount} {receipt.asset}
          </p>
        </div>
      )}

      {/* Recipient rows */}
      {receipt.recipients.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-medium text-[var(--pe-muted)]">
            Recipient{receipt.recipients.length === 1 ? "" : "s"}
          </p>
          <ul className="space-y-1.5">
            {receipt.recipients.map((r, idx) => (
              <li
                key={`${r.address}-${idx}`}
                className="flex items-center justify-between gap-2 rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)]/70 px-3 py-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-mono text-[11px] text-[var(--pe-ink)] truncate" title={r.address}>
                    {r.role && <strong className="block font-sans">{r.role}</strong>}
                    {r.address.slice(0, 8)}…{r.address.slice(-6)}
                  </span>
                  <button
                    type="button"
                    aria-label={`Copy address ${r.address.slice(0, 6)}`}
                    onClick={() => void copyValue(r.address, r.address)}
                    className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-[var(--pe-muted)] hover:bg-[var(--pe-card)] hover:text-[var(--pe-ink)]"
                  >
                    {copiedKey === r.address ? <Check size={13} weight="bold" /> : <Copy size={13} />}
                  </button>
                </div>
                {r.amount && (
                  <span className="shrink-0 font-mono text-xs font-semibold text-[var(--pe-ink)]">
                    {r.amount} {receipt.asset}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Footer: Tx Hash + Stellar Expert Proof */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--pe-border)] pt-2.5">
        <button
          type="button"
          onClick={() => void copyValue("tx", receipt.txHash)}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--pe-border)] bg-[var(--pe-subtle)] px-2.5 font-mono text-[11px] text-[var(--pe-muted)] hover:text-[var(--pe-ink)]"
          title={receipt.txHash}
        >
          <span>{copiedKey === "tx" ? "Hash copied" : `Tx ${receipt.txHash.slice(0, 8)}…${receipt.txHash.slice(-6)}`}</span>
          {copiedKey === "tx" ? <Check size={12} weight="bold" /> : <Copy size={12} />}
        </button>

        {explorerUrl && (
          <a
            href={explorerUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[var(--pe-accent)] px-3 text-[11px] font-semibold text-[var(--pe-accent-ink)] hover:opacity-90"
          >
            <span>View on Stellar Expert</span>
            <ArrowSquareOut size={13} weight="bold" />
          </a>
        )}
      </div>
    </motion.div>
  );
}
