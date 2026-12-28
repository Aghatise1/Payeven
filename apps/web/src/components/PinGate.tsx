"use client";
import { PinReset } from "./PinReset";

import type { AuthUser, DashboardSnapshot } from "@payfair/shared";
import { Check } from "@phosphor-icons/react";
import { useState, type FormEvent } from "react";
import { payfairApi } from "../lib/api";

function PinDigits({ label, value, onChange, approved = false, disabled = false, autocomplete }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  approved?: boolean;
  disabled?: boolean;
  autocomplete: string;
}) {
  return (
    <label className="block space-y-2">
      <span className="text-sm">{label}</span>
      <span className="pe-pin-digits relative mx-auto grid max-w-60 grid-cols-4 gap-2" data-approved={approved}>
        {Array.from({ length: 4 }, (_, index) => (
          <span key={index} aria-hidden="true" data-current={value.length === index}
            className="pe-pin-cell grid aspect-square place-items-center rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)]">
            <span className="pe-pin-dot h-2 w-2 rounded-full bg-current" data-filled={index < value.length} />
          </span>
        ))}
        <input type="password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} required
          autoComplete={autocomplete} disabled={disabled}
          className="absolute inset-0 h-full w-full cursor-text opacity-0"
          value={value} onChange={(event) => onChange(event.target.value.replace(/\D/g, ""))} />
        <Check size={25} weight="bold" className="pe-pin-check pointer-events-none absolute left-1/2 top-1/2" aria-hidden="true" />
      </span>
    </label>
  );
}

export function PinGate({ mode, onDone, onSignOut }: {
  mode: "setup" | "unlock";
  onDone: (user: AuthUser, snapshot?: DashboardSnapshot) => Promise<void>;
  onSignOut: () => Promise<void>;
}) {
  const [pin, setPin] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [approved, setApproved] = useState(false);

  async function submitPinValue(pinValue: string, confirmValue: string) {
    if (busy || approved) return;
    if (pinValue.length !== 4) return;
    if (mode === "setup" && pinValue !== confirmValue) {
      setError("The PINs do not match.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { user, snapshot } = await payfairApi.submitPin(mode, pinValue);
      setApproved(true);
      await onDone(user, snapshot);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not verify your PIN.");
      if (mode === "unlock") setPin("");
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    await submitPinValue(pin, confirmation);
  }

  function handlePinChange(next: string) {
    setPin(next);
    setError("");
    if (mode === "unlock" && next.length === 4) {
      void submitPinValue(next, confirmation);
    }
  }

  function handleConfirmChange(next: string) {
    setConfirmation(next);
    setError("");
    if (mode === "setup" && pin.length === 4 && next.length === 4) {
      void submitPinValue(pin, next);
    }
  }

  return (
    <main className="pe-glass-canvas grid min-h-[100dvh] place-items-center p-4 text-[var(--pe-ink)]">
      <form onSubmit={submit} className="pe-glass-panel pe-modal w-full max-w-sm space-y-5 rounded-2xl p-6">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold tracking-tight">
            {mode === "setup" ? "Create your app PIN" : "Unlock PayEven"}
          </h1>
          <p className="text-xs text-[var(--pe-muted)]">
            {mode === "setup"
              ? "Protects your cards, bills, and wallet on this device."
              : "Enter your 4-digit PIN to continue."}
          </p>
        </div>
        <PinDigits label="Four-digit PIN" value={pin} onChange={handlePinChange}
          approved={approved} disabled={busy} autocomplete={mode === "setup" ? "new-password" : "current-password"} />
        {mode === "setup" && (
          <PinDigits label="Confirm PIN" value={confirmation} onChange={handleConfirmChange}
            approved={approved} disabled={busy} autocomplete="new-password" />
        )}
        {approved && <span className="sr-only" role="status">PIN accepted</span>}
        {error && (
          <p role="alert" className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-600 dark:text-rose-300">
            {error}
          </p>
        )}
        <button disabled={busy} className="pe-press min-h-11 w-full rounded-xl bg-[var(--pe-invert-bg)] px-4 py-3 text-sm font-semibold text-[var(--pe-invert-ink)] disabled:opacity-60">
          {approved ? "PIN accepted" : busy ? "Checking…" : mode === "setup" ? "Save PIN and continue" : "Unlock"}
        </button>
        {mode==="unlock" && <PinReset label="Forgot PIN?" />}
        <button type="button" onClick={() => void onSignOut()} className="pe-press min-h-11 w-full rounded-xl text-sm font-medium text-[var(--pe-muted)] hover:bg-[var(--pe-subtle)] hover:text-[var(--pe-ink)]">
          Sign out
        </button>
      </form>
    </main>
  );
}
