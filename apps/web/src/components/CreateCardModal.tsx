"use client";

import { useEffect, useState } from "react";
import { Check, X } from "@phosphor-icons/react";
import { MAX_SUB_CARDS, type CardCategory } from "@payfair/shared";
import {
  CARD_COLOR_THEMES,
  CardNetworkLogo,
  getCardColorTheme,
  RealisticCardChip,
  type CardNetwork,
} from "./CardNetworkLogo";

interface CreateCardModalProps {
  open: boolean;
  currentCardCount: number;
  busy: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    label: string;
    category: CardCategory;
    linkedService: string;
    tag: string;
    monthlyBudgetNgn: number;
    initialAllocationNgn: number;
    inactivityThresholdDays: number;
    autoSweepEnabled: boolean;
    isFreeTrial: boolean;
    trialDaysTotal: number | null;
    trialDaysRemaining: number | null;
    colorId: string;
    network: CardNetwork;
  }) => Promise<void>;
}

const NETWORKS: Array<{ id: CardNetwork; label: string }> = [
  { id: "verve", label: "Verve" },
  { id: "mastercard", label: "Mastercard" },
  { id: "visa", label: "Visa" },
  { id: "amex", label: "Amex" },
];

export function CreateCardModal({
  open,
  currentCardCount,
  busy,
  onClose,
  onSubmit,
}: CreateCardModalProps) {
  const [label, setLabel] = useState("Netflix Standard");
  const [linkedService, setLinkedService] = useState("Netflix");
  const [category, setCategory] = useState<CardCategory>("SUBSCRIPTION");
  const [network, setNetwork] = useState<CardNetwork>("verve");
  const [colorId, setColorId] = useState("crimson-spark");
  const [monthlyBudgetNgn, setMonthlyBudgetNgn] = useState(7000);
  const [initialAllocationNgn, setInitialAllocationNgn] = useState(14000);
  const [inactivityThresholdDays, setInactivityThresholdDays] = useState(14);
  const [autoSweepEnabled, setAutoSweepEnabled] = useState(true);
  const [isFreeTrial, setIsFreeTrial] = useState(true);
  const [trialDaysTotal, setTrialDaysTotal] = useState(3);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    if (!open) {
      setError(null);
      setSuccess(false);
      return;
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const previewTheme = getCardColorTheme(colorId);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (label.trim().length < 2 || linkedService.trim().length < 2) {
      setError("Enter a card name and linked service (at least 2 characters).");
      return;
    }
    try {
      await onSubmit({
        label: label.trim(),
        category,
        linkedService: linkedService.trim(),
        tag: isFreeTrial
          ? "Free Trial"
          : category === "BILL"
            ? "Bills"
            : "Subscriptions",
        monthlyBudgetNgn: Number(monthlyBudgetNgn),
        initialAllocationNgn: Number(initialAllocationNgn),
        inactivityThresholdDays: Number(inactivityThresholdDays),
        autoSweepEnabled,
        isFreeTrial,
        trialDaysTotal: isFreeTrial ? Number(trialDaysTotal) : null,
        trialDaysRemaining: isFreeTrial ? 1 : null,
        colorId,
        network,
      });
      setSuccess(true);
      window.setTimeout(() => {
        setSuccess(false);
        onClose();
      }, 600);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not issue card.");
    }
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
        aria-labelledby="create-card-title"
        className="pe-modal max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[var(--pe-border-strong)] bg-[var(--pe-card)] p-6 text-[var(--pe-ink)]"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="create-card-title"
              className="text-lg font-semibold tracking-tight"
            >
              Generate custom card ({currentCardCount + 1} of {MAX_SUB_CARDS})
            </h2>
            <p className="mt-1 text-xs text-[var(--pe-muted)]">
              Choose network, physical finish, spending cap, and free-trial
              protection.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="pe-press cursor-pointer rounded-lg p-1.5 text-[var(--pe-muted)] hover:bg-[var(--pe-subtle)] hover:text-[var(--pe-ink)]"
          >
            <X size={18} />
          </button>
        </div>

        {/* Live Realistic Card Preview */}
        <div
          style={{
            backgroundImage: `${previewTheme.specular}, ${previewTheme.background}`,
            borderColor: previewTheme.border,
            color: previewTheme.textColor,
          }}
          className="relative mt-4 flex flex-col justify-between overflow-hidden rounded-xl border p-4"
        >
          <div className="flex items-start justify-between">
            <div>
              <p
                className="text-[11px]"
                style={{ color: previewTheme.mutedColor }}
              >
                {isFreeTrial
                  ? `${trialDaysTotal}-day free trial`
                  : linkedService || "Service"}
              </p>
              <p className="text-sm font-semibold">{label || "New Card"}</p>
            </div>
            <CardNetworkLogo
              network={network}
              lightText={previewTheme.lightText}
            />
          </div>
          <div className="mt-5 flex items-center justify-between">
            <RealisticCardChip
              lightText={previewTheme.lightText}
              showContactless
            />
            <span className="font-mono text-xs tracking-[0.14em]">
              4291 •••• •••• 0000
            </span>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium">Card network</span>
              <div className="grid grid-cols-2 gap-1.5">
                {NETWORKS.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => setNetwork(n.id)}
                    className={`pe-press cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                      network === n.id
                        ? "border-[var(--pe-accent)] bg-[var(--pe-accent-soft)] text-[var(--pe-ink)]"
                        : "border-[var(--pe-border-strong)] text-[var(--pe-muted)] hover:text-[var(--pe-ink)]"
                    }`}
                  >
                    {n.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium">Physical finish</span>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {CARD_COLOR_THEMES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setColorId(t.id)}
                    aria-label={`Choose ${t.name}`}
                    title={t.name}
                    className={`pe-press h-6 w-6 cursor-pointer rounded-full border-2 ${
                      colorId === t.id
                        ? "scale-110 border-[var(--pe-accent)]"
                        : "border-[var(--pe-border-strong)]"
                    }`}
                    style={{ backgroundColor: t.swatch }}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="card-label" className="text-xs font-medium">
                Card name
              </label>
              <input
                id="card-label"
                required
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                className="rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-bg)] px-3 py-2 text-sm outline-none"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="card-service" className="text-xs font-medium">
                Connected app or service
              </label>
              <input
                id="card-service"
                required
                value={linkedService}
                onChange={(e) => setLinkedService(e.target.value)}
                className="rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-bg)] px-3 py-2 text-sm outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="card-category" className="text-xs font-medium">
                Purpose
              </label>
              <select
                id="card-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as CardCategory)}
                className="rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-bg)] px-2.5 py-2 text-xs outline-none"
              >
                <option value="SUBSCRIPTION">Subscription</option>
                <option value="BILL">Bill</option>
                <option value="PAYROLL">Payroll</option>
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="card-budget" className="text-xs font-medium">
                Monthly cap (₦)
              </label>
              <input
                id="card-budget"
                type="number"
                min={500}
                required
                value={monthlyBudgetNgn}
                onChange={(e) => setMonthlyBudgetNgn(Number(e.target.value))}
                className="rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-bg)] px-2.5 py-2 font-mono text-xs tabular-nums outline-none"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="card-fund" className="text-xs font-medium">
                Initial balance (₦)
              </label>
              <input
                id="card-fund"
                type="number"
                min={0}
                required
                value={initialAllocationNgn}
                onChange={(e) =>
                  setInitialAllocationNgn(Number(e.target.value))
                }
                className="rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-bg)] px-2.5 py-2 font-mono text-xs tabular-nums outline-none"
              />
            </div>
          </div>

          {/* Free Trial Guard Option */}
          <div className="rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-3.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex cursor-pointer items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={isFreeTrial}
                  onChange={(e) => setIsFreeTrial(e.target.checked)}
                  className="h-4 w-4 accent-[var(--pe-accent)]"
                />
                <span>Guard as Free Trial (auto-alert / auto-cancel)</span>
              </label>

              {isFreeTrial && (
                <div className="flex items-center gap-1.5">
                  {[3, 7, 14].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setTrialDaysTotal(d)}
                      className={`cursor-pointer rounded border px-2 py-0.5 font-mono text-[11px] ${
                        trialDaysTotal === d
                          ? "border-[var(--pe-accent)] bg-[var(--pe-accent-soft)] font-semibold"
                          : "border-[var(--pe-border-strong)] text-[var(--pe-muted)]"
                      }`}
                    >
                      {d}d
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--pe-muted)]">
              <input
                type="checkbox"
                checked={autoSweepEnabled}
                onChange={(e) => setAutoSweepEnabled(e.target.checked)}
                className="h-4 w-4 accent-[var(--pe-accent)]"
              />
              <span>Auto-sweep idle balance to Yield (14.5% APY)</span>
            </label>

            <div className="flex items-center gap-2 text-xs">
              <label htmlFor="card-idle" className="text-[var(--pe-muted)]">
                Idle days:
              </label>
              <input
                id="card-idle"
                type="number"
                min={3}
                max={90}
                value={inactivityThresholdDays}
                onChange={(e) =>
                  setInactivityThresholdDays(Number(e.target.value))
                }
                className="w-16 rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-bg)] px-2 py-1 font-mono text-xs tabular-nums outline-none"
              />
            </div>
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-lg border border-[var(--pe-accent)] bg-[var(--pe-accent-soft)] px-3 py-2 text-xs font-medium"
            >
              {error}
            </p>
          )}

          {success && (
            <p
              role="status"
              className="flex items-center gap-2 rounded-lg bg-[var(--pe-accent)] px-3 py-2 text-xs font-semibold text-[var(--pe-accent-ink)]"
            >
              <Check size={14} weight="bold" />
              <span>Card created and added to your Spiral Fan.</span>
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 border-t border-[var(--pe-border)] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="pe-press cursor-pointer rounded-lg border border-[var(--pe-border-strong)] px-4 py-2 text-xs font-medium hover:bg-[var(--pe-subtle)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="pe-press cursor-pointer rounded-lg bg-[var(--pe-accent)] px-4 py-2 text-xs font-semibold text-[var(--pe-accent-ink)] hover:opacity-90 disabled:opacity-50"
            >
              {busy ? "Generating..." : "Generate card"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
