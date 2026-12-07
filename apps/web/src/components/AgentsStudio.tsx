"use client";

import { useMemo, useState } from "react";
import {
  ChatCircleDots,
  Lightning,
  Prohibit,
  ShieldCheck,
  Sparkle,
} from "@phosphor-icons/react";
import { formatNgn, MAX_SUB_CARDS, type DashboardSnapshot } from "@payfair/shared";
import { OGLET_PROFILES } from "./AiChatWorkspace";
import { OgletFace, type OgletAgentId } from "./OgletAgentCrew";

interface AgentsStudioProps {
  snapshot: DashboardSnapshot;
  busy: boolean;
  initialAgent?: OgletAgentId;
  onChatWithAgent: (agent: OgletAgentId) => void;
  onOpenTurboModal: () => void;
  onRequestKillSwitch: () => void;
  onRunScan: () => Promise<void>;
}

const CAPABILITY_SCORES: Record<
  OgletAgentId,
  Array<{ label: string; value: number }>
> = {
  cookie: [
    { label: "Accuracy", value: 98 },
    { label: "Relevance", value: 95 },
    { label: "Speed", value: 92 },
    { label: "Coverage", value: 94 },
    { label: "Safety", value: 99 },
  ],
  bean: [
    { label: "Accuracy", value: 96 },
    { label: "Relevance", value: 92 },
    { label: "Speed", value: 97 },
    { label: "Coverage", value: 91 },
    { label: "Safety", value: 98 },
  ],
  pebble: [
    { label: "Accuracy", value: 97 },
    { label: "Relevance", value: 94 },
    { label: "Speed", value: 90 },
    { label: "Coverage", value: 93 },
    { label: "Safety", value: 96 },
  ],
  sun: [
    { label: "Accuracy", value: 99 },
    { label: "Relevance", value: 96 },
    { label: "Speed", value: 94 },
    { label: "Coverage", value: 95 },
    { label: "Safety", value: 97 },
  ],
  wobble: [
    { label: "Accuracy", value: 95 },
    { label: "Relevance", value: 98 },
    { label: "Speed", value: 89 },
    { label: "Coverage", value: 96 },
    { label: "Safety", value: 97 },
  ],
};

function buildPentagonPoints(values: number[], cx: number, cy: number, radius: number): string {
  return values
    .map((val, i) => {
      const ang = -Math.PI / 2 + (i * Math.PI * 2) / values.length;
      const r = (val / 100) * radius;
      return `${(cx + Math.cos(ang) * r).toFixed(1)},${(cy + Math.sin(ang) * r).toFixed(1)}`;
    })
    .join(" ");
}

export function AgentsStudio({
  snapshot,
  busy,
  initialAgent = "cookie",
  onChatWithAgent,
  onOpenTurboModal,
  onRequestKillSwitch,
  onRunScan,
}: AgentsStudioProps) {
  const [selectedId, setSelectedId] = useState<OgletAgentId>(initialAgent);
  const { vault, cards, tasks, proposals, transactions } = snapshot;

  const profile = useMemo(
    () => OGLET_PROFILES.find((a) => a.id === selectedId) ?? OGLET_PROFILES[0],
    [selectedId]
  );

  const allocatedCardsTotal = cards.reduce((s, c) => s + c.allocatedBalanceNgn, 0);
  const totalTreasury = Math.max(
    1,
    vault.mainBalanceNgn + vault.yieldBalanceNgn + allocatedCardsTotal
  );
  const usedPct = Math.min(100, Math.round((allocatedCardsTotal / totalTreasury) * 100));
  const pendingCount = proposals.filter((p) => p.status === "PENDING_APPROVAL").length;
  const isTurbo = vault.autonomyMode === "TURBO";

  const capabilities = CAPABILITY_SCORES[selectedId];
  const outerRing = buildPentagonPoints([100, 100, 100, 100, 100], 64, 64, 48);
  const midRing = buildPentagonPoints([60, 60, 60, 60, 60], 64, 64, 48);
  const dataPoly = buildPentagonPoints(
    capabilities.map((c) => c.value),
    64,
    64,
    48
  );

  const routingMix = [
    { label: "Card & Trial Guard", pct: 46, color: "#b7b7c2" },
    { label: "Yield Sweeps", pct: 28, color: "#93939f" },
    { label: "Scheduled Bills", pct: 18, color: "#F2542D" },
    { label: "Spend Audits", pct: 8, color: "#E879B9" },
  ];

  const latencyBuckets = [
    { label: "<0.5s", pct: 32 },
    { label: "0.5–1s", pct: 58 },
    { label: "1–2s", pct: 92 },
    { label: "2–4s", pct: 44 },
  ];

  // Deterministic 7×14 activity heatmap cells seeded from agent index + real transaction count
  const heatmapCells = useMemo(() => {
    const seed = selectedId.charCodeAt(0) + transactions.length * 7;
    return Array.from({ length: 7 * 14 }, (_, idx) => {
      const v = (idx * 17 + seed * 13) % 19;
      if (v > 14) return 3;
      if (v > 10) return 2;
      if (v > 6) return 1;
      return 0;
    });
  }, [selectedId, transactions.length]);

  const segments = 24;
  const filledSegments = Math.round((usedPct / 100) * segments);

  return (
    <div className="space-y-5">
      {/* Page Title & Agent Roster Selector */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-[var(--pe-ink)]">
            Agent Detail
          </h2>
          <p className="mt-0.5 text-xs text-[var(--pe-muted)]">
            Meet your Bobs. Each looks after a different part of your payments.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void onRunScan()}
            className="pe-press inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-card)] px-3 text-xs font-medium text-[var(--pe-ink)] hover:border-[var(--pe-accent)] disabled:opacity-50"
          >
            <Sparkle size={13} weight="fill" className="text-[var(--pe-accent)]" />
            <span>Run Team Scan</span>
          </button>

          <button
            type="button"
            onClick={() => onChatWithAgent(selectedId)}
            className="pe-press inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl bg-[var(--pe-accent)] px-3.5 text-xs font-semibold text-[var(--pe-accent-ink)] hover:opacity-90"
          >
            <ChatCircleDots size={15} weight="fill" />
            <span>Open AI chat</span>
          </button>
        </div>
      </div>

      {/* 5-Agent Team Switcher Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {OGLET_PROFILES.map((agent) => {
          const active = agent.id === selectedId;
          return (
            <button
              key={agent.id}
              type="button"
              onClick={() => setSelectedId(agent.id)}
              className={`pe-press flex cursor-pointer items-center gap-3 rounded-2xl p-3 text-left transition-all ${
                active
                  ? "pe-focal-white"
                  : "pe-glass-panel hover:border-[var(--pe-accent)]/40"
              }`}
            >
              <OgletFace agent={agent.id} size={34} />
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold">{agent.name}</p>
                <p
                  className={`truncate text-[11px] ${
                    active ? "opacity-70" : "text-[var(--pe-muted)]"
                  }`}
                >
                  {agent.role}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Row 1: Agent Identity Card + Action Routing Flow */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="pe-glass-panel flex flex-col justify-between rounded-[20px] p-5 lg:col-span-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)]">
                <OgletFace agent={profile.id} size={48} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-lg font-semibold text-[var(--pe-ink)]">
                    {profile.name}
                  </h3>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--pe-accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--pe-accent)]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--pe-accent)]" />
                    On duty
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-[var(--pe-muted)]">
                  {profile.role} · {profile.tagline}
                </p>
              </div>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-3 gap-2 border-t border-[var(--pe-border)] pt-4 text-xs">
            <div>
              <p className="text-[11px] text-[var(--pe-muted)]">Cards Monitored</p>
              <p className="mt-0.5 font-mono text-sm font-semibold text-[var(--pe-ink)] tabular-nums">
                {cards.length} / {MAX_SUB_CARDS}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[var(--pe-muted)]">Pending Queue</p>
              <p className="mt-0.5 font-mono text-sm font-semibold text-[var(--pe-ink)] tabular-nums">
                {pendingCount} alert{pendingCount === 1 ? "" : "s"}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[var(--pe-muted)]">Scheduled Bills</p>
              <p className="mt-0.5 font-mono text-sm font-semibold text-[var(--pe-ink)] tabular-nums">
                {tasks.length} active
              </p>
            </div>
          </div>
        </div>

        {/* Action Routing Flow */}
        <div className="pe-glass-panel flex flex-col justify-between rounded-[20px] p-5 lg:col-span-6">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-[var(--pe-ink)]">
              Vault action routing
            </h3>
            <span className="font-mono text-[11px] text-[var(--pe-muted)] tabular-nums">
              {transactions.length + proposals.length} total ops
            </span>
          </div>

          <div className="mt-4 grid grid-cols-1 items-center gap-4 sm:grid-cols-12">
            <div className="rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] p-3.5 sm:col-span-4">
              <p className="font-mono text-xl font-semibold text-[var(--pe-ink)] tabular-nums">
                {transactions.length + proposals.length}
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--pe-muted)]">
                Total checks &amp; ops
              </p>
            </div>

            <div className="space-y-2 sm:col-span-8">
              {routingMix.map((row) => (
                <div key={row.label} className="flex items-center gap-3 text-xs">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: row.color }}
                  />
                  <span className="w-32 shrink-0 truncate text-[var(--pe-muted)]">
                    {row.label}
                  </span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--pe-subtle)]">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${row.pct}%`, backgroundColor: row.color }}
                    />
                  </div>
                  <span className="w-8 text-right font-mono text-[11px] font-semibold text-[var(--pe-ink)] tabular-nums">
                    {row.pct}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Row 2: Segmented Budget Gauge + Capability Pentagon + Speed Distribution */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Monthly Budget Segmented Gauge */}
        <div className="pe-glass-panel rounded-[20px] p-5 lg:col-span-4">
          <h3 className="text-xs font-semibold text-[var(--pe-ink)]">
            Allocated card budget
          </h3>
          <div className="mt-4 flex items-center gap-5">
            <div className="relative flex h-[112px] w-[112px] shrink-0 items-center justify-center">
              <svg width="112" height="112" viewBox="0 0 112 112">
                {Array.from({ length: segments }, (_, i) => {
                  const angle = -90 + (i * 360) / segments;
                  const rad = (angle * Math.PI) / 180;
                  const x1 = 56 + Math.cos(rad) * 38;
                  const y1 = 56 + Math.sin(rad) * 38;
                  const x2 = 56 + Math.cos(rad) * 48;
                  const y2 = 56 + Math.sin(rad) * 48;
                  const active = i < filledSegments;
                  return (
                    <line
                      key={i}
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={active ? "var(--pe-accent)" : "var(--pe-border-strong)"}
                      strokeWidth="3.5"
                      strokeLinecap="round"
                    />
                  );
                })}
              </svg>
              <div className="absolute text-center">
                <p className="font-mono text-lg font-semibold text-[var(--pe-ink)] tabular-nums">
                  {usedPct}%
                </p>
                <p className="text-[10px] text-[var(--pe-muted)]">Allocated</p>
              </div>
            </div>

            <div className="min-w-0 flex-1 space-y-2.5 text-xs">
              <div className="flex justify-between gap-2 border-b border-[var(--pe-border)] pb-2">
                <span className="text-[var(--pe-muted)]">On cards</span>
                <span className="font-mono font-semibold text-[var(--pe-ink)] tabular-nums">
                  {formatNgn(allocatedCardsTotal)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--pe-muted)]">Treasury</span>
                <span className="font-mono font-semibold text-[var(--pe-ink)] tabular-nums">
                  {formatNgn(totalTreasury)}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Capability Performance Pentagon */}
        <div className="pe-glass-panel rounded-[20px] p-5 lg:col-span-4">
          <h3 className="text-xs font-semibold text-[var(--pe-ink)]">
            Capability performance
          </h3>
          <div className="mt-3 flex items-center gap-4">
            <svg width="128" height="128" viewBox="0 0 128 128" className="shrink-0">
              <polygon
                points={outerRing}
                fill="none"
                stroke="var(--pe-border-strong)"
                strokeWidth="1"
              />
              <polygon
                points={midRing}
                fill="none"
                stroke="var(--pe-border)"
                strokeWidth="1"
              />
              <polygon
                points={dataPoly}
                fill="rgba(170, 170, 185, 0.18)"
                stroke="var(--pe-accent)"
                strokeWidth="2"
                strokeLinejoin="round"
              />
            </svg>

            <div className="min-w-0 flex-1 space-y-1.5 text-xs">
              {capabilities.map((c) => (
                <div key={c.label} className="flex items-center justify-between gap-2">
                  <span className="text-[var(--pe-muted)]">{c.label}</span>
                  <span className="font-mono font-semibold text-[var(--pe-ink)] tabular-nums">
                    {c.value}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Settlement / Response Speed Bars */}
        <div className="pe-glass-panel flex flex-col justify-between rounded-[20px] p-5 lg:col-span-4">
          <h3 className="text-xs font-semibold text-[var(--pe-ink)]">
            Settlement speed distribution
          </h3>
          <div className="mt-4 flex h-28 items-end gap-3">
            {latencyBuckets.map((b) => (
              <div key={b.label} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                <div className="flex h-full w-full items-end">
                  <div
                    className="w-full rounded-t-lg"
                    style={{
                      height: `${b.pct}%`,
                      background:
                        "linear-gradient(180deg, #d4d4dc 0%, rgba(160, 160, 175, 0.28) 100%)",
                    }}
                  />
                </div>
                <span className="font-mono text-[10px] text-[var(--pe-muted)]">
                  {b.label}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Row 3: Autonomy Configuration + Activity Heatmap */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="pe-glass-panel rounded-[20px] p-5 lg:col-span-6">
          <h3 className="text-xs font-semibold text-[var(--pe-ink)]">
            Agent autonomy &amp; guardrails
          </h3>
          <p className="mt-1 text-xs text-[var(--pe-muted)]">
            {isTurbo
              ? `Signed Turbo Mode is active (${vault.turboPolicy?.signerName}, cap ${formatNgn(vault.turboPolicy?.maxPerTxNgn ?? 0)} per tx).`
              : "Ask-First is active. Agents draft actions and wait for your approval in Review Desk."}
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold ${
                !isTurbo
                  ? "pe-focal-white"
                  : "border border-[var(--pe-border)] text-[var(--pe-muted)]"
              }`}
            >
              <ShieldCheck size={14} weight="fill" />
              <span>Ask-First Review</span>
            </span>

            {isTurbo ? (
              <button
                type="button"
                disabled={busy}
                onClick={onRequestKillSwitch}
                className="pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-red-500/40 bg-red-500/15 px-3.5 py-2 text-xs font-semibold text-red-400 hover:bg-red-500/25 disabled:opacity-50"
              >
                <Prohibit size={14} weight="bold" />
                <span>Revoke Turbo (Kill Switch)</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={onOpenTurboModal}
                className="pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[var(--pe-accent)] px-3.5 py-2 text-xs font-semibold text-[var(--pe-accent-ink)] hover:opacity-90 disabled:opacity-50"
              >
                <Lightning size={14} weight="fill" />
                <span>Sign Turbo Guardrails</span>
              </button>
            )}
          </div>
        </div>

        {/* 14-Week Activity Heatmap */}
        <div className="pe-glass-panel rounded-[20px] p-5 lg:col-span-6">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-[var(--pe-ink)]">
              Activity heatmap
            </h3>
            <span className="font-mono text-[10px] text-[var(--pe-muted)]">
              Last 14 weeks
            </span>
          </div>

          <div className="mt-4 grid grid-cols-14 gap-1.5">
            {heatmapCells.map((lvl, idx) => (
              <span
                key={idx}
                className="aspect-square rounded-[4px]"
                style={{
                  backgroundColor:
                    lvl === 0
                      ? "var(--pe-subtle)"
                      : lvl === 1
                        ? "rgba(170, 170, 185, 0.24)"
                        : lvl === 2
                          ? "rgba(170, 170, 185, 0.52)"
                          : "#b7b7c2",
                }}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
