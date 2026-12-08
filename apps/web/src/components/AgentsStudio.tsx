"use client";

import { useEffect, useState } from "react";
import {
  ChatCircleDots,
  Check,
  Plus,
  Trash,
  WarningCircle,
} from "@phosphor-icons/react";
import type { DashboardSnapshot } from "@payfair/shared";
import { OgletFace, type OgletAgentId } from "./OgletAgentCrew";

export interface CustomBob {
  id: string;
  name: string;
  kind: OgletAgentId;
  tone: BobTone;
  tasks: string[];
  preferences?: string;
  isPrimary?: boolean;
}

interface AgentsStudioProps {
  snapshot: DashboardSnapshot;
  busy: boolean;
  initialAgent?: OgletAgentId;
  onRunScan?: () => Promise<void>;
  onChatWithAgent: (agent: OgletAgentId, bobId?: string) => void;
  onOpenTurboModal?: () => void;
  onRequestKillSwitch?: () => void;
}

type BobTone = "Friendly" | "Serious" | "Concise" | "Playful";

const BOB_KINDS: Array<{ id: OgletAgentId; label: string }> = [
  { id: "cookie", label: "Cookie" },
  { id: "bean", label: "Bean" },
  { id: "pebble", label: "Pebble" },
  { id: "sun", label: "Sun" },
  { id: "wobble", label: "Wobble" },
];

const TONES: readonly BobTone[] = ["Friendly", "Serious", "Concise", "Playful"];

const AVAILABLE_TASKS = [
  "Subscriptions & Free Trials",
  "Virtual Cards",
  "Airtime & Data",
  "DStv & Utilities",
  "Salary Payouts",
  "Recurring Bills",
  "Crypto Price Triggers",
  "Yield Sweeps",
  "Spend Audits",
  "Wallet Monitoring",
  "Batch Payouts",
];

const DEFAULT_BOBS: CustomBob[] = [
  {
    id: "bob_primary",
    name: "Bob",
    kind: "cookie",
    tone: "Friendly",
    tasks: ["Subscriptions & Free Trials", "Virtual Cards", "Recurring Bills", "Crypto Price Triggers"],
    isPrimary: true,
  },
];

const STORAGE_KEY = "payeven_custom_bobs_v1";
const ACTIVE_BOB_STORAGE_KEY = "payeven_active_bob_id_v1";

export function AgentsStudio({ onChatWithAgent }: AgentsStudioProps) {
  const [bobs, setBobs] = useState<CustomBob[]>(DEFAULT_BOBS);
  const [selectedId, setSelectedId] = useState<string>("bob_primary");
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as CustomBob[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          // Ensure the primary AI is named Bob unless user explicitly renamed it to something else
          const migrated = parsed.map((b) =>
            b.id === "bob_primary" && b.name === "Cookie"
              ? { ...b, name: "Bob" }
              : b
          );
          setBobs(migrated);
          try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
          } catch {
            // Ignore
          }
          const activeId = window.localStorage.getItem(ACTIVE_BOB_STORAGE_KEY);
          if (activeId && migrated.some((b) => b.id === activeId)) {
            setSelectedId(activeId);
          } else {
            setSelectedId(migrated[0].id);
          }
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  function persist(next: CustomBob[]) {
    setBobs(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 1600);
    } catch {
      // Ignore
    }
  }

  function openChatForBob(bob: CustomBob) {
    try {
      window.localStorage.setItem(ACTIVE_BOB_STORAGE_KEY, bob.id);
      window.localStorage.setItem("payeven_bob_kind", bob.kind);
      window.localStorage.setItem("payeven_bob_name", bob.name);
    } catch {
      // Ignore
    }
    onChatWithAgent(bob.kind, bob.id);
  }

  const activeBob = bobs.find((b) => b.id === selectedId) ?? bobs[0];

  function updateActive(patch: Partial<CustomBob>) {
    persist(
      bobs.map((b) => (b.id === activeBob.id ? { ...b, ...patch } : b))
    );
  }

  function toggleTask(taskLabel: string) {
    const exists = activeBob.tasks.includes(taskLabel);
    const nextTasks = exists
      ? activeBob.tasks.filter((t) => t !== taskLabel)
      : [...activeBob.tasks, taskLabel];
    updateActive({ tasks: nextTasks });
  }

  function createNewBob() {
    const usedKinds = new Set(bobs.map((b) => b.kind));
    const nextKindMeta =
      BOB_KINDS.find((k) => !usedKinds.has(k.id)) ??
      BOB_KINDS[bobs.length % BOB_KINDS.length];
    const newBob: CustomBob = {
      id: `bob_${Date.now()}`,
      name: nextKindMeta.label,
      kind: nextKindMeta.id,
      tone: "Friendly",
      tasks: [],
    };
    const next = [...bobs, newBob];
    persist(next);
    setSelectedId(newBob.id);
  }

  function deleteBob(id: string) {
    if (bobs.length <= 1) return;
    const next = bobs.filter((b) => b.id !== id);
    persist(next);
    if (selectedId === id) setSelectedId(next[0].id);
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-semibold tracking-tight text-[var(--pe-ink)]">
          Your Bobs
        </h2>
        <button
          type="button"
          onClick={createNewBob}
          className="pe-press inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl bg-[var(--pe-invert-bg)] px-4 py-2 text-xs font-semibold text-[var(--pe-invert-ink)]"
        >
          <Plus size={14} weight="bold" />
          <span>Create Bob</span>
        </button>
      </div>

      {/* Bob Selector Strip (Starts with 1 main Bob; grows as user creates dedicated Bobs) */}
      <div className="flex flex-wrap gap-2.5">
        {bobs.map((b) => {
          const active = b.id === activeBob.id;
          return (
            <button
              key={b.id}
              type="button"
              onClick={() => setSelectedId(b.id)}
              className={`pe-press flex min-h-12 cursor-pointer items-center gap-2.5 rounded-2xl border px-3.5 py-2 text-left transition-colors ${
                active
                  ? "border-[var(--pe-invert-bg)] bg-[var(--pe-invert-bg)] text-[var(--pe-invert-ink)]"
                  : "border-[var(--pe-border-strong)] bg-[var(--pe-card)] text-[var(--pe-ink)] hover:border-[var(--pe-accent)]"
              }`}
            >
              <OgletFace agent={b.kind} size={28} />
              <div>
                <p className="text-xs font-semibold leading-tight">{b.name}</p>
                <p className="font-mono text-[10px] opacity-70">
                  {b.tasks.length} {b.tasks.length === 1 ? "task" : "tasks"}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Clean Minimal Control Panel for Selected Bob */}
      <section className="pe-glass-panel rounded-2xl p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--pe-border)] pb-5">
          <div className="flex items-center gap-4">
            <div className="rounded-full border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] p-2.5">
              <OgletFace agent={activeBob.kind} size={56} mood="happy" />
            </div>
            <div>
              <h3 className="text-lg font-semibold text-[var(--pe-ink)]">
                {activeBob.name}
              </h3>
              <p className="text-xs text-[var(--pe-muted)]">
                {activeBob.isPrimary ? "Main Bob" : "Dedicated Bob"} · {activeBob.tone}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {savedNotice && (
              <span className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 font-mono text-[10px] font-semibold text-emerald-400">
                Preferences saved
              </span>
            )}
            <button
              type="button"
              onClick={() => openChatForBob(activeBob)}
              className="pe-press inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl bg-[var(--pe-invert-bg)] px-4 py-2 text-xs font-semibold text-[var(--pe-invert-ink)]"
            >
              <ChatCircleDots size={14} weight="fill" />
              <span>Chat with {activeBob.name}</span>
            </button>
            {!activeBob.isPrimary && (
              <button
                type="button"
                aria-label={`Delete ${activeBob.name}`}
                onClick={() => deleteBob(activeBob.id)}
                className="pe-press inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl border border-[var(--pe-border-strong)] text-[var(--pe-muted)] hover:text-[var(--pe-ink)]"
              >
                <Trash size={15} />
              </button>
            )}
          </div>
        </div>

        {/* Name, Look & Speech Style */}
        <div className="grid gap-5 sm:grid-cols-3">
          <label className="block text-xs font-medium text-[var(--pe-muted)]">
            Name
            <input
              type="text"
              maxLength={24}
              value={activeBob.name}
              onChange={(e) => updateActive({ name: e.target.value })}
              placeholder="Cookie, Pebble, Salary Bob…"
              className="mt-1.5 w-full rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 py-2.5 text-sm font-medium text-[var(--pe-ink)] outline-none"
            />
          </label>

          <div>
            <p className="text-xs font-medium text-[var(--pe-muted)]">Look</p>
            <div className="mt-1.5 flex items-center gap-1.5">
              {BOB_KINDS.map((k) => {
                const active = activeBob.kind === k.id;
                return (
                  <button
                    key={k.id}
                    type="button"
                    title={k.label}
                    aria-label={k.label}
                    onClick={() => updateActive({ kind: k.id })}
                    className={`pe-press flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl border transition-colors ${
                      active
                        ? "border-[var(--pe-invert-bg)] bg-[var(--pe-invert-bg)]"
                        : "border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] opacity-75 hover:opacity-100"
                    }`}
                  >
                    <OgletFace agent={k.id} size={24} />
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-[var(--pe-muted)]">
              Speech style
            </p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {TONES.map((t) => {
                const active = activeBob.tone === t;
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => updateActive({ tone: t })}
                    className={`pe-press cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                      active
                        ? "border-[var(--pe-invert-bg)] bg-[var(--pe-invert-bg)] text-[var(--pe-invert-ink)]"
                        : "border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] text-[var(--pe-ink)]"
                    }`}
                  >
                    {t}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Custom Preferences & Domain Rules */}
        <label className="block text-xs font-medium text-[var(--pe-muted)]">
          Preferences &amp; guardrails (strictly followed in chat)
          <input
            type="text"
            maxLength={140}
            value={activeBob.preferences ?? ""}
            onChange={(e) => updateActive({ preferences: e.target.value })}
            placeholder={
              activeBob.isPrimary
                ? "e.g. Always keep replies short, warn me before spending over ₦20,000"
                : "e.g. Only track SOL & BTC alerts, keep replies ultra-brief"
            }
            className="mt-1.5 w-full rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 py-2.5 text-xs text-[var(--pe-ink)] outline-none"
          />
        </label>

        {/* Assigned Tasks */}
        <div>
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[var(--pe-muted)]">
              Assigned tasks ({activeBob.tasks.length})
            </p>
            {activeBob.tasks.length > 10 && (
              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--pe-ink)]">
                <WarningCircle size={13} />
                Not advised to assign more than 10 tasks to one Bob
              </span>
            )}
          </div>

          <div className="mt-2.5 flex flex-wrap gap-2">
            {AVAILABLE_TASKS.map((t) => {
              const checked = activeBob.tasks.includes(t);
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => toggleTask(t)}
                  className={`pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                    checked
                      ? "border-[var(--pe-invert-bg)] bg-[var(--pe-invert-bg)] text-[var(--pe-invert-ink)]"
                      : "border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] text-[var(--pe-ink)] hover:border-[var(--pe-accent)]"
                  }`}
                >
                  {checked && <Check size={12} weight="bold" />}
                  <span>{t}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
