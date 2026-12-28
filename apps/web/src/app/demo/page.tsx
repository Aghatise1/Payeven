"use client";

import "../utilities.css";
import "../workspace.css";
import { useEffect, useState } from "react";
import Link from "next/link";
import { PayEvenMark } from "@/components/Navbar";
import { OgletFace } from "@/components/OgletAgentCrew";

const EXAMPLE_RECIPIENTS = [
  { name: "Alex", role: "Director of Photography", address: "GAAZI4TC…OCCWN7", initial: 50, revised: 50 },
  { name: "Sam", role: "Sound Engineer", address: "GBZXN7PI…XFDNMA", initial: 50, revised: 50 },
  { name: "Chris", role: "Editor", address: "GD5DJQDQ…R4V7ZK", initial: 50, revised: 75 },
];

export default function TryDemoPage() {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [revised, setRevised] = useState(false);
  const [earmarked, setEarmarked] = useState(false);

  const totalPayout = revised ? 175 : 150;
  const remainingBeforeSavings = 1000 - totalPayout;
  const savingsEarmark = earmarked ? 200 : 0;
  const availableAfterSavings = remainingBeforeSavings - savingsEarmark;

  return (
    <div className="pe-workspace min-h-screen bg-[var(--pe-bg)] text-[var(--pe-ink)]">
      <header className="border-b border-[var(--pe-border)] bg-[var(--pe-card)]">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <PayEvenMark />
            <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
              Stellar Testnet · Demo
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/login"
              className="inline-flex min-h-11 items-center rounded-xl border border-[var(--pe-border-strong)] px-3.5 text-xs font-medium hover:border-[var(--pe-accent)]"
            >
              Sign in
            </Link>
            <Link
              href="/signup"
              className="inline-flex min-h-11 items-center rounded-xl bg-[var(--pe-accent)] px-3.5 text-xs font-semibold text-[var(--pe-accent-ink)]"
            >
              Create account
            </Link>
          </div>
        </div>
      </header>

      <main id="main-content" className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6">
        <div
          role="note"
          className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-4 text-xs text-amber-900 dark:text-amber-200"
        >
          <strong>Example project.</strong> Explore the numbers without connecting a wallet. No funds move.
        </div>

        <section className="space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight">
            Wedding Shoot
          </h1>
          <p className="text-sm text-[var(--pe-muted)]">
            After a client pays 1,000 test XLM for a shoot, see who is owed what, how Bob revises the crew plan, and what remains after settlement.
          </p>
        </section>

        {/* Step 1: Client Invoice */}
        <section className="rounded-2xl border border-[var(--pe-border)] bg-[var(--pe-card)] p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">1. Client Invoice Matched (Example Record)</h2>
            <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
              EXAMPLE · 1,000 XLM
            </span>
          </div>
          <p className="text-xs text-[var(--pe-muted)]">
            Unique reference <span className="font-mono text-[var(--pe-ink)]">PE-INV-DEMO1000</span> matched to the producer&apos;s primary Stellar Testnet account and credited to internal project accounting for <strong>Wedding Shoot</strong>.
          </p>
        </section>

        {/* Step 2: Bob Conversation & Editable Revision */}
        <section className="rounded-2xl border border-[var(--pe-border)] bg-[var(--pe-card)] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <OgletFace agent="cookie" size={32} trackPointer={false} />
              <div>
                <h2 className="text-sm font-semibold">2. Bob Prepares &amp; Revises Crew Payouts</h2>
                <p className="text-[11px] text-[var(--pe-muted)]">
                  Bob drafts the split. You review and sign in Freighter.
                </p>
              </div>
            </div>
            <button
              type="button" disabled={!ready}
              onClick={() => setRevised((v) => !v)}
              className="min-h-11 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3.5 text-xs font-medium hover:border-[var(--pe-accent)]"
            >
              {revised ? "Show initial 150 XLM draft" : "Change Chris to 75 XLM"}
            </button>
          </div>

          <div className="space-y-2">
            {EXAMPLE_RECIPIENTS.map((r) => (
              <div
                key={r.name}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] px-3.5 py-2.5 text-xs"
              >
                <div>
                  <p className="font-semibold">
                    {r.name} <span className="font-normal text-[var(--pe-muted)]">· {r.role}</span>
                  </p>
                  <p className="font-mono text-[10px] text-[var(--pe-muted)]">{r.address} · User-confirmed example</p>
                </div>
                <strong className="font-mono">{revised ? r.revised : r.initial} XLM</strong>
              </div>
            ))}
          </div>

          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
            <div className="rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-3">
              <dt className="text-[11px] text-[var(--pe-muted)]">Crew payout total</dt>
              <dd className="font-mono text-sm font-semibold">{totalPayout} XLM</dd>
            </div>
            <div className="rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-3">
              <dt className="text-[11px] text-[var(--pe-muted)]">Est. network fee (3 ops)</dt>
              <dd className="font-mono text-sm font-semibold">0.00003 XLM</dd>
            </div>
            <div className="rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-3">
              <dt className="text-[11px] text-[var(--pe-muted)]">Remaining before savings and fees</dt>
              <dd className="font-mono text-sm font-semibold">{remainingBeforeSavings} XLM</dd>
            </div>
            <div className="rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-3">
              <dt className="text-[11px] text-[var(--pe-muted)]">After savings, before fees</dt>
              <dd className="font-mono text-sm font-semibold">{availableAfterSavings} XLM</dd>
            </div>
          </dl>
        </section>

        {/* Step 3: Optional Savings Earmark */}
        <section className="rounded-2xl border border-[var(--pe-border)] bg-[var(--pe-card)] p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold">3. Optional 20% Savings Earmark (Approval-Only)</h2>
              <p className="text-xs text-[var(--pe-muted)]">
                Set aside 200 XLM in the project budget. The funds stay in your wallet.
              </p>
            </div>
            <button
              type="button" disabled={!ready}
              onClick={() => setEarmarked((v) => !v)}
              className="min-h-11 rounded-xl border border-[var(--pe-border-strong)] px-3.5 text-xs font-medium hover:border-[var(--pe-accent)]"
            >
              {earmarked ? "Remove earmark" : "Set aside 200 XLM"}
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}
