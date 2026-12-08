"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Plus, X } from "@phosphor-icons/react";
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
    allowedMerchants: string[];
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

const PURPOSE_PRESETS: Array<{
  id: string;
  label: string;
  category: CardCategory;
  tag: string;
  merchants: string[];
  budget: number;
}> = [
  {
    id: "entertainment",
    label: "Entertainment",
    category: "SUBSCRIPTION",
    tag: "Entertainment",
    merchants: ["Netflix", "Spotify"],
    budget: 12000,
  },
  {
    id: "editing",
    label: "Editing",
    category: "SUBSCRIPTION",
    tag: "Editing",
    merchants: ["CapCut", "Adobe"],
    budget: 28500,
  },
  {
    id: "utilities",
    label: "Rent & Utilities",
    category: "BILL",
    tag: "Rent & Utilities",
    merchants: ["Airtel Home Wi-Fi", "Power Utility"],
    budget: 35000,
  },
  {
    id: "food",
    label: "Food",
    category: "BILL",
    tag: "Food",
    merchants: ["Chowdeck"],
    budget: 40000,
  },
  {
    id: "social",
    label: "Social",
    category: "SUBSCRIPTION",
    tag: "Social",
    merchants: ["Instagram", "X"],
    budget: 18000,
  },
];

const STEPS = [
  { id: 1, title: "Purpose" },
  { id: 2, title: "Budget" },
  { id: 3, title: "Style" },
] as const;

export function CreateCardModal({
  open,
  currentCardCount,
  busy,
  onClose,
  onSubmit,
}: CreateCardModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [label, setLabel] = useState("Entertainment");
  const [category, setCategory] = useState<CardCategory>("SUBSCRIPTION");
  const [tag, setTag] = useState("Entertainment");
  const [merchants, setMerchants] = useState<string[]>(["Netflix", "Spotify"]);
  const [merchantDraft, setMerchantDraft] = useState("");
  const [network, setNetwork] = useState<CardNetwork>("verve");
  const [colorId, setColorId] = useState("obsidian-matte");
  const [monthlyBudgetNgn, setMonthlyBudgetNgn] = useState(12000);
  const [initialAllocationNgn, setInitialAllocationNgn] = useState(12000);
  const [inactivityThresholdDays, setInactivityThresholdDays] = useState(14);
  const [autoSweepEnabled, setAutoSweepEnabled] = useState(true);
  const [isFreeTrial, setIsFreeTrial] = useState(false);
  const [trialDaysTotal, setTrialDaysTotal] = useState(7);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    if (!open) {
      setStep(1);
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

  function applyPreset(preset: (typeof PURPOSE_PRESETS)[number]) {
    setLabel(preset.label);
    setCategory(preset.category);
    setTag(preset.tag);
    setMerchants(preset.merchants);
    setMonthlyBudgetNgn(preset.budget);
    setInitialAllocationNgn(preset.budget);
    setError(null);
  }

  function addMerchantChip() {
    const cleaned = merchantDraft.trim();
    if (cleaned.length < 2) return;
    if (!merchants.some((m) => m.toLowerCase() === cleaned.toLowerCase())) {
      setMerchants((prev) => [...prev, cleaned]);
    }
    setMerchantDraft("");
  }

  function goNext() {
    setError(null);
    if (step === 1) {
      const pending = merchantDraft.trim();
      const effectiveMerchants =
        pending.length >= 2
          ? Array.from(new Set([...merchants, pending]))
          : merchants;
      if (pending.length >= 2) {
        setMerchants(effectiveMerchants);
        setMerchantDraft("");
      }
      if (label.trim().length < 2 || effectiveMerchants.length === 0) {
        setError("Give this card a name and at least one approved merchant.");
        return;
      }
      setStep(2);
      return;
    }
    if (step === 2) {
      if (Number(monthlyBudgetNgn) < 500) {
        setError("Monthly limit must be at least ₦500.");
        return;
      }
      setStep(3);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (step < 3) {
      goNext();
      return;
    }
    setError(null);
    try {
      await onSubmit({
        label: label.trim(),
        category,
        linkedService: merchants[0],
        allowedMerchants: merchants,
        tag: isFreeTrial ? "Free Trial" : tag || label.trim(),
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
      }, 450);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not issue prepaid card."
      );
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
        className="pe-modal w-full max-w-md rounded-2xl border border-[var(--pe-border-strong)] bg-[var(--pe-card-solid)] p-6 text-[var(--pe-ink)]"
      >
        {/* Minimalist Header + 3-Step Indicator */}
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--pe-muted)]">
              Step {step} of 3 · Card {currentCardCount + 1}/{MAX_SUB_CARDS}
            </p>
            <h2
              id="create-card-title"
              className="mt-0.5 text-lg font-semibold tracking-tight"
            >
              {step === 1
                ? "What is this card for?"
                : step === 2
                  ? "Set budget & guardrails"
                  : "Pick card finish & rail"}
            </h2>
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

        {/* Clean 3-Segment Progress Bar */}
        <div className="mt-4 grid grid-cols-3 gap-1.5">
          {STEPS.map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => {
                if (st.id < step) setStep(st.id);
              }}
              className={`h-1.5 rounded-full transition-colors ${
                st.id <= step
                  ? "bg-[var(--pe-invert-bg)]"
                  : "bg-[var(--pe-border-strong)]"
              } ${st.id < step ? "cursor-pointer" : "cursor-default"}`}
              aria-label={`Step ${st.id}: ${st.title}`}
            />
          ))}
        </div>

        {/* Compact Live Card Preview */}
        <div
          style={{
            backgroundImage: `${previewTheme.specular}, ${previewTheme.background}`,
            borderColor: previewTheme.border,
            color: previewTheme.textColor,
          }}
          className="relative mt-5 flex h-[142px] flex-col justify-between overflow-hidden rounded-xl border p-4"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p
                className="truncate text-[11px]"
                style={{ color: previewTheme.mutedColor }}
              >
                {merchants.join(" · ") || "Approved merchants"}
              </p>
              <p className="mt-0.5 truncate text-sm font-semibold">
                {label || "Prepaid Card"}
              </p>
            </div>
            <CardNetworkLogo
              network={network}
              lightText={previewTheme.lightText}
            />
          </div>
          <div className="flex items-center justify-between">
            <RealisticCardChip lightText={previewTheme.lightText} showContactless />
            <span className="font-mono text-[11px] opacity-85">
              PREPAID DEBIT
            </span>
          </div>
        </div>

        {/* Step Content */}
        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {step === 1 && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-1.5">
                {PURPOSE_PRESETS.map((preset) => {
                  const active = label === preset.label;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyPreset(preset)}
                      className={`pe-press cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-medium ${
                        active
                          ? "border-[var(--pe-invert-bg)] bg-[var(--pe-invert-bg)] text-[var(--pe-invert-ink)]"
                          : "border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] text-[var(--pe-ink)]"
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="card-label" className="text-xs font-medium">
                  Card name
                </label>
                <input
                  id="card-label"
                  required
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  className="rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 py-2 text-xs outline-none"
                />
              </div>

              <div>
                <label htmlFor="merchant-input" className="text-xs font-medium">
                  Approved merchants
                </label>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {merchants.map((m) => (
                    <span
                      key={m}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-2.5 py-1 text-xs"
                    >
                      <span>{m}</span>
                      {merchants.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setMerchants((prev) => prev.filter((item) => item !== m))
                          }
                          aria-label={`Remove ${m}`}
                          className="cursor-pointer opacity-70 hover:opacity-100"
                        >
                          <X size={11} weight="bold" />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
                <div className="mt-2 flex gap-2">
                  <input
                    id="merchant-input"
                    type="text"
                    value={merchantDraft}
                    onChange={(e) => setMerchantDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addMerchantChip();
                      }
                    }}
                    placeholder="Add merchant (e.g. Netflix, CapCut)"
                    className="flex-1 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 py-2 text-xs outline-none"
                  />
                  <button
                    type="button"
                    onClick={addMerchantChip}
                    className="pe-press inline-flex cursor-pointer items-center gap-1 rounded-xl border border-[var(--pe-border-strong)] px-3 py-2 text-xs font-medium"
                  >
                    <Plus size={12} weight="bold" />
                    <span>Add</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label htmlFor="card-budget" className="text-xs font-medium">
                    Monthly limit (₦)
                  </label>
                  <input
                    id="card-budget"
                    type="number"
                    min={500}
                    value={monthlyBudgetNgn}
                    onChange={(e) => setMonthlyBudgetNgn(Number(e.target.value))}
                    className="rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 py-2 font-mono text-xs tabular-nums outline-none"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="card-alloc" className="text-xs font-medium">
                    Initial funding (₦)
                  </label>
                  <input
                    id="card-alloc"
                    type="number"
                    min={0}
                    value={initialAllocationNgn}
                    onChange={(e) =>
                      setInitialAllocationNgn(Number(e.target.value))
                    }
                    className="rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 py-2 font-mono text-xs tabular-nums outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="card-idle" className="text-xs font-medium">
                  Flag idle after (days)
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
                  className="w-32 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 py-2 font-mono text-xs tabular-nums outline-none"
                />
              </div>

              <div className="space-y-2.5 border-t border-[var(--pe-border)] pt-3 text-xs">
                <label className="flex cursor-pointer items-center justify-between gap-2">
                  <span>Guard as a free trial</span>
                  <input
                    type="checkbox"
                    checked={isFreeTrial}
                    onChange={(e) => setIsFreeTrial(e.target.checked)}
                  />
                </label>

                {isFreeTrial && (
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="trial-days" className="text-[var(--pe-muted)]">
                      Trial length (days)
                    </label>
                    <input
                      id="trial-days"
                      type="number"
                      min={1}
                      max={60}
                      value={trialDaysTotal}
                      onChange={(e) => setTrialDaysTotal(Number(e.target.value))}
                      className="w-20 rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-2 py-1 font-mono text-xs"
                    />
                  </div>
                )}

                <label className="flex cursor-pointer items-center justify-between gap-2">
                  <span>Sweep idle balance automatically</span>
                  <input
                    type="checkbox"
                    checked={autoSweepEnabled}
                    onChange={(e) => setAutoSweepEnabled(e.target.checked)}
                  />
                </label>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <div>
                <p className="text-xs font-medium">Card finish</p>
                <div className="mt-2.5 flex flex-wrap gap-2.5">
                  {CARD_COLOR_THEMES.map((theme) => (
                    <button
                      key={theme.id}
                      type="button"
                      title={theme.name}
                      onClick={() => setColorId(theme.id)}
                      className={`pe-press flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border-2 ${
                        colorId === theme.id
                          ? "border-[var(--pe-ink)]"
                          : "border-transparent"
                      }`}
                      style={{ backgroundColor: theme.swatch }}
                    >
                      {colorId === theme.id && (
                        <Check
                          size={14}
                          weight="bold"
                          color={theme.lightText ? "#fff" : "#111"}
                        />
                      )}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-xs font-medium">Card network</p>
                <div className="mt-2.5 grid grid-cols-2 gap-2">
                  {NETWORKS.map((net) => (
                    <button
                      key={net.id}
                      type="button"
                      onClick={() => setNetwork(net.id)}
                      className={`pe-press cursor-pointer rounded-xl border py-2 text-xs font-medium ${
                        network === net.id
                          ? "border-[var(--pe-invert-bg)] bg-[var(--pe-invert-bg)] text-[var(--pe-invert-ink)]"
                          : "border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] text-[var(--pe-ink)]"
                      }`}
                    >
                      {net.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {error && (
            <p
              role="alert"
              className="rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 py-2 text-xs font-medium"
            >
              {error}
            </p>
          )}

          {success && (
            <p
              role="status"
              className="flex items-center gap-2 rounded-xl bg-[var(--pe-invert-bg)] px-3 py-2 text-xs font-semibold text-[var(--pe-invert-ink)]"
            >
              <Check size={14} weight="bold" />
              <span>Prepaid virtual card created.</span>
            </p>
          )}

          {/* Clean Step Navigation Footer */}
          <div className="flex items-center justify-between gap-2 border-t border-[var(--pe-border)] pt-4">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                className="pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--pe-border-strong)] px-3.5 py-2 text-xs font-medium"
              >
                <ArrowLeft size={13} />
                <span>Back</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="pe-press cursor-pointer rounded-xl border border-[var(--pe-border-strong)] px-3.5 py-2 text-xs font-medium"
              >
                Cancel
              </button>
            )}

            {step < 3 ? (
              <button
                key="wizard-next"
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  goNext();
                }}
                className="pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[var(--pe-invert-bg)] px-4 py-2 text-xs font-semibold text-[var(--pe-invert-ink)]"
              >
                <span>Continue</span>
                <ArrowRight size={13} weight="bold" />
              </button>
            ) : (
              <button
                key="wizard-submit"
                type="submit"
                disabled={busy || currentCardCount >= MAX_SUB_CARDS}
                className="pe-press cursor-pointer rounded-xl bg-[var(--pe-invert-bg)] px-4 py-2 text-xs font-semibold text-[var(--pe-invert-ink)] disabled:opacity-40"
              >
                {busy ? "Creating..." : "Create prepaid card"}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
