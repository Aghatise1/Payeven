"use client";

import { useState } from "react";
import { ArrowLeft, ArrowRight, Check, X } from "@phosphor-icons/react";
import { OgletFace, type OgletAgentId } from "./OgletAgentCrew";

interface WelcomeTutorialModalProps {
  open: boolean;
  userName: string;
  onDismiss: () => void;
  onJumpTo: (target: "projects" | "chat" | "wallet") => void;
}

const STEPS: Array<{
  bob: OgletAgentId;
  title: string;
  line: string;
}> = [
  {
    bob: "cookie",
    title: "1. Set up your shoot",
    line: "Open Projects, create a shoot and add your crew.",
  },
  {
    bob: "bean",
    title: "2. Track your invoice",
    line: "Give your client the Stellar Testnet address and invoice reference.",
  },
  {
    bob: "pebble",
    title: "3. Review your crew split",
    line: "Ask Bob to draft payouts. Check the amounts and sign in Freighter.",
  },
];

export function WelcomeTutorialModal({
  open,
  userName,
  onDismiss,
  onJumpTo,
}: WelcomeTutorialModalProps) {
  const [idx, setIdx] = useState(0);

  if (!open) return null;

  const current = STEPS[idx];
  const isLast = idx === STEPS.length - 1;
  const firstName = userName.trim().split(" ")[0] || "there";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-tutorial-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
    >
      <div className="pe-glass-panel w-full max-w-sm rounded-2xl p-6 text-[var(--pe-ink)] shadow-2xl">
        <div className="flex items-center justify-between gap-3">
          <h2
            id="welcome-tutorial-title"
            className="text-base font-semibold tracking-tight"
          >
            Welcome, {firstName}
          </h2>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close tutorial"
            className="pe-press flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl text-[var(--pe-muted)] hover:bg-[var(--pe-subtle)] hover:text-[var(--pe-ink)]"
          >
            <X size={16} />
          </button>
        </div>

        {/* 3-Segment Progress */}
        <div className="mt-3 grid grid-cols-3 gap-1.5">
          {STEPS.map((st, i) => (
            <div
              key={st.title}
              className={`h-1 rounded-full transition-colors ${
                i <= idx ? "bg-[var(--pe-invert-bg)]" : "bg-[var(--pe-border-strong)]"
              }`}
            />
          ))}
        </div>

        {/* Minimal Single-Focus Stage */}
        <div className="mt-6 flex flex-col items-center py-4 text-center">
          <OgletFace agent={current.bob} size={72} mood="happy" />
          <h3 className="mt-5 text-base font-semibold text-[var(--pe-ink)]">
            {current.title}
          </h3>
          <p className="mt-1.5 text-xs text-[var(--pe-muted)]">
            {current.line}
          </p>
        </div>

        {/* Quick Actions on Last Step */}
        {isLast && (
          <div className="mt-3 grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => {
                onDismiss();
                onJumpTo("wallet");
              }}
              className="pe-press cursor-pointer rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-2 py-2 text-[11px] font-medium hover:border-[var(--pe-accent)]"
            >
              Wallet
            </button>
            <button
              type="button"
              onClick={() => {
                onDismiss();
                onJumpTo("projects");
              }}
              className="pe-press cursor-pointer rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-2 py-2 text-[11px] font-medium hover:border-[var(--pe-accent)]"
            >
              Projects
            </button>
            <button
              type="button"
              onClick={() => {
                onDismiss();
                onJumpTo("chat");
              }}
              className="pe-press cursor-pointer rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-2 py-2 text-[11px] font-medium hover:border-[var(--pe-accent)]"
            >
              Ask Bob
            </button>
          </div>
        )}

        {/* Footer */}
        <div className="mt-5 flex items-center justify-between gap-2 border-t border-[var(--pe-border)] pt-4">
          {idx > 0 ? (
            <button
              type="button"
              onClick={() => setIdx((n) => Math.max(0, n - 1))}
              className="pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--pe-border-strong)] px-3.5 py-2 text-xs font-medium"
            >
              <ArrowLeft size={13} />
              <span>Back</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onDismiss}
              className="pe-press cursor-pointer rounded-xl px-2 py-2 text-xs font-medium text-[var(--pe-muted)] hover:text-[var(--pe-ink)]"
            >
              Skip
            </button>
          )}

          {!isLast ? (
            <button
              key="tut-next"
              type="button"
              onClick={() => setIdx((n) => Math.min(STEPS.length - 1, n + 1))}
              className="pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[var(--pe-invert-bg)] px-4 py-2 text-xs font-semibold text-[var(--pe-invert-ink)]"
            >
              <span>Next</span>
              <ArrowRight size={13} weight="bold" />
            </button>
          ) : (
            <button
              key="tut-done"
              type="button"
              onClick={onDismiss}
              className="pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[var(--pe-invert-bg)] px-4 py-2 text-xs font-semibold text-[var(--pe-invert-ink)]"
            >
              <Check size={13} weight="bold" />
              <span>Done</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
