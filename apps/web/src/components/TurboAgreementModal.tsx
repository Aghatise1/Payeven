"use client";

import { useEffect, useState } from "react";
import { Check, Eye, EyeSlash, X } from "@phosphor-icons/react";

interface TurboAgreementModalProps {
  open: boolean;
  defaultSignerName: string;
  busy: boolean;
  onClose: () => void;
  onSign: (payload: {
    signerName: string;
    maxPerTxNgn: number;
    maxMonthlyNgn: number;
    allowedTags: string[];
    acceptedRiskDisclosure: true;
  }) => Promise<void>;
}

const SCOPES = ["Subscriptions", "Bills", "Monthly Salary", "JAMB Batch"];

export function TurboAgreementModal({
  open,
  defaultSignerName,
  busy,
  onClose,
  onSign,
}: TurboAgreementModalProps) {
  const [signerName, setSignerName] = useState(defaultSignerName);
  const [passphrase, setPassphrase] = useState("");
  const [showPassphrase, setShowPassphrase] = useState(false);
  const [maxPerTxNgn, setMaxPerTxNgn] = useState(100_000);
  const [maxMonthlyNgn, setMaxMonthlyNgn] = useState(500_000);
  const [allowedTags, setAllowedTags] = useState<string[]>([
    "Subscriptions",
    "Bills",
  ]);
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signedOk, setSignedOk] = useState(false);

  useEffect(() => {
    if (!open) {
      setError(null);
      setSignedOk(false);
      return;
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  function toggleScope(scope: string) {
    setAllowedTags((prev) =>
      prev.includes(scope) ? prev.filter((t) => t !== scope) : [...prev, scope]
    );
  }

  async function handleSign(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (signerName.trim().length < 2) {
      setError("Enter your full name to sign.");
      return;
    }
    if (passphrase.trim().length < 4) {
      setError("Enter a 4+ character confirmation PIN or passphrase.");
      return;
    }
    if (!accepted) {
      setError("Accept the autonomous execution terms before signing.");
      return;
    }
    if (allowedTags.length === 0) {
      setError("Choose at least one allowed category.");
      return;
    }

    try {
      await onSign({
        signerName: signerName.trim(),
        maxPerTxNgn: Number(maxPerTxNgn),
        maxMonthlyNgn: Number(maxMonthlyNgn),
        allowedTags,
        acceptedRiskDisclosure: true,
      });
      setSignedOk(true);
      window.setTimeout(() => {
        setSignedOk(false);
        onClose();
      }, 650);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not sign agreement."
      );
    }
  }

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="turbo-modal-title"
        className="pe-modal w-full max-w-lg rounded-2xl border border-[var(--pe-border-strong)] bg-[var(--pe-card)] p-6 text-[var(--pe-ink)]"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="turbo-modal-title"
              className="text-lg font-semibold tracking-tight"
            >
              Sign Turbo Mode agreement
            </h2>
            <p className="mt-1 text-xs text-[var(--pe-muted)]">
              Authorizes automatic execution within hard caps, anchored on
              Stellar Testnet.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="pe-press flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl text-[var(--pe-muted)] hover:bg-[var(--pe-rail)] hover:text-[var(--pe-ink)]"
          >
            <X size={18} />
          </button>
        </div>

        <p className="mt-4 border-y border-[var(--pe-border)] py-3 text-xs leading-relaxed text-[var(--pe-muted)]">
          PayEven will automatically freeze inactive cards, sweep idle balances
          to Yield, and pay scheduled bills up to your caps without waiting for
          manual confirmation. You can revoke this instantly in Settings with
          the Kill Switch.
        </p>

        <form onSubmit={handleSign} className="mt-4 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="turbo-per-tx" className="text-xs font-medium">
                Max per-payment cap (₦)
              </label>
              <input
                id="turbo-per-tx"
                type="number"
                min={1000}
                required
                value={maxPerTxNgn}
                onChange={(e) => setMaxPerTxNgn(Number(e.target.value))}
                className="rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-bg)] px-3 py-2 font-mono text-sm tabular-nums outline-none"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="turbo-monthly" className="text-xs font-medium">
                Max monthly cap (₦)
              </label>
              <input
                id="turbo-monthly"
                type="number"
                min={5000}
                required
                value={maxMonthlyNgn}
                onChange={(e) => setMaxMonthlyNgn(Number(e.target.value))}
                className="rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-bg)] px-3 py-2 font-mono text-sm tabular-nums outline-none"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium">Allowed categories</span>
            <div className="flex flex-wrap gap-2">
              {SCOPES.map((scope) => {
                const active = allowedTags.includes(scope);
                return (
                  <button
                    key={scope}
                    type="button"
                    onClick={() => toggleScope(scope)}
                    className={`pe-press cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-medium ${
                      active
                        ? "border-[var(--pe-invert-bg)] bg-[var(--pe-invert-bg)] text-[var(--pe-invert-ink)]"
                        : "border-[var(--pe-border-strong)] text-[var(--pe-muted)] hover:text-[var(--pe-ink)]"
                    }`}
                  >
                    {scope}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="turbo-signer" className="text-xs font-medium">
                Full name
              </label>
              <input
                id="turbo-signer"
                required
                value={signerName}
                onChange={(e) => setSignerName(e.target.value)}
                className="rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-bg)] px-3 py-2 text-sm outline-none"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="turbo-pin" className="text-xs font-medium">
                Confirmation PIN / Passphrase
              </label>
              <div className="relative">
                <input
                  id="turbo-pin"
                  type={showPassphrase ? "text" : "password"}
                  required
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  className="w-full rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-bg)] py-2 pr-9 pl-3 text-sm outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassphrase((v) => !v)}
                  aria-label={
                    showPassphrase ? "Hide passphrase" : "Show passphrase"
                  }
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer text-[var(--pe-muted)] hover:text-[var(--pe-ink)]"
                >
                  {showPassphrase ? <EyeSlash size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>
          </div>

          <label className="flex cursor-pointer items-start gap-2.5 text-xs text-[var(--pe-muted)]">
            <input
              type="checkbox"
              checked={accepted}
              onChange={(e) => setAccepted(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[var(--pe-ink)]"
            />
            <span>
              I accept autonomous execution within these caps and anchoring my
              agreement hash on Stellar Testnet.
            </span>
          </label>

          {error && (
            <p
              role="alert"
              className="rounded-lg border border-[var(--pe-ink)] bg-[var(--pe-rail)] px-3 py-2 text-xs font-medium"
            >
              {error}
            </p>
          )}

          {signedOk && (
            <p
              role="status"
              className="flex items-center gap-2 rounded-lg bg-[var(--pe-invert-bg)] px-3 py-2 text-xs font-semibold text-[var(--pe-invert-ink)]"
            >
              <Check size={14} weight="bold" />
              <span>Agreement signed and anchored on Stellar.</span>
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 border-t border-[var(--pe-border)] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="pe-press cursor-pointer rounded-lg border border-[var(--pe-border-strong)] px-4 py-2 text-xs font-medium hover:bg-[var(--pe-rail)]"
            >
              Keep Ask-First
            </button>
            <button
              type="submit"
              disabled={busy}
              className="pe-press cursor-pointer rounded-lg bg-[var(--pe-invert-bg)] px-4 py-2 text-xs font-semibold text-[var(--pe-invert-ink)] hover:opacity-90 disabled:opacity-50"
            >
              {busy ? "Anchoring..." : "Sign & enable Turbo"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
