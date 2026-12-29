"use client";
import { StellarAllowanceButton } from "./StellarAllowance";

import type {BobAccount} from "../lib/api";
import { type ReactNode, useMemo, useState } from "react";
import { motion } from "motion/react";
import {
  ArrowRight,
  ChatCircleDots,
  CheckCircle,
  CreditCard,
  Sparkle,
  Wallet,
  XCircle,
} from "@phosphor-icons/react";
import {
  formatNgn,
  MAX_SUB_CARDS,
  type AgentProposal,
  type DashboardSnapshot,
  type VirtualSubCard,
} from "@payfair/shared";
import { OgletFace, type OgletAgentId } from "./OgletAgentCrew";

interface OverviewDashboardProps {
  snapshot: DashboardSnapshot;
  busy: boolean;
  wallet?: BobAccount;
  walletPanel: ReactNode;
  onOpenNewCard: () => void;
  onRunScan: () => Promise<void>;
  onApproveProposal: (proposal: AgentProposal) => void;
  onRejectProposal: (proposalId: string) => Promise<void>;
  onChatWithAgent: (agent: OgletAgentId) => void;
  onNavigateTab: (
    tab: "wallet" | "cards" | "alerts" | "bills" | "yield" | "chat" | "agents"
  ) => void;
  onSimulateIdleAndScan: (card: VirtualSubCard) => Promise<void>;
}

function formatXlm(units: number) {
  return (units / 10_000_000).toLocaleString("en-US", {maximumFractionDigits: 7}) + " XLM";
}

type ChartRange = "6m" | "12m";
type EvidenceTab = "overview" | "stellar" | "rules";

const EASE_OUT: [number, number, number, number] = [0.23, 1, 0.32, 1];

export function OverviewDashboard({
  snapshot,
  busy,
  wallet, walletPanel,
  onOpenNewCard,
  onRunScan,
  onApproveProposal,
  onRejectProposal,
  onChatWithAgent,
  onNavigateTab,
  onSimulateIdleAndScan,
}: OverviewDashboardProps) {

  const { cards, tasks, proposals } = snapshot;

  const [chartRange, setChartRange] = useState<ChartRange>("6m");
  const [hoveredBar, setHoveredBar] = useState<number | null>(null);
  const [selectedProposalId, setSelectedProposalId] = useState<string | null>(
    null
  );
  const [evidenceTab, setEvidenceTab] = useState<EvidenceTab>("overview");

  const reportingMonth = useMemo(() => {
    const today = new Date();
    const months = ["January", "February", "March", "April", "May", "June",
      "July", "August", "September", "October", "November", "December"];
    return months[today.getMonth()] + " " + today.getFullYear();
  }, []);

  const pendingProposals = useMemo(
    () => proposals.filter((p) => p.status === "PENDING_APPROVAL"),
    [proposals]
  );

  const selectedProposal =
    pendingProposals.find((p) => p.id === selectedProposalId) ??
    pendingProposals[0] ??
    null;
  const selectedCard = selectedProposal?.cardId
    ? cards.find((c) => c.id === selectedProposal.cardId) ?? null
    : cards[0] ?? null;


  const frozenCount = cards.filter((c) => c.status === "FROZEN").length;
  const idleCount = cards.filter(
    (c) =>
      c.status !== "FROZEN" &&
      c.activity.daysInactive >= c.inactivityThresholdDays
  ).length;
  const healthyCount = Math.max(0, cards.length - frozenCount - idleCount);

  const chartData = useMemo(() => {
    const count = chartRange === "6m" ? 6 : 12;
    const now = new Date();
    return Array.from({ length: count }, (_, index) => {
      const month = new Date(now.getFullYear(), now.getMonth() - count + index + 1, 1);
      let sent = 0, swapped = 0;
      for (const tx of wallet?.history ?? []) {
        const date = new Date(tx.created_at);
        if (tx.status !== "confirmed" || date.getFullYear() !== month.getFullYear() ||
            date.getMonth() !== month.getMonth()) continue;
        const units = Math.round(Number(tx.amount) * 10_000_000);
        if (tx.destination.startsWith("G") && !tx.destination.endsWith("|USDC")) sent += units;
        if (tx.destination === "Swap XLM to USDC") swapped += units;
      }
      return { sent, swapped, total: sent + swapped,
        label: month.toLocaleDateString("en-US", { month: "short" }),
        fullMonth: month.toLocaleDateString("en-US", { month: "long", year: "numeric" }) };
    });
  }, [chartRange, wallet?.history]);

  const peak = Math.max(1, ...chartData.flatMap(d => [d.sent, d.swapped]));
  const activePoint =
    hoveredBar !== null && chartData[hoveredBar]
      ? chartData[hoveredBar]
      : chartData[chartData.length - 1];

  // Donut ring geometry for Card Health
  const donutR = 36;
  const donutC = 2 * Math.PI * donutR;
  const totalCardUnits = Math.max(1, cards.length);
  const healthyArc = (healthyCount / totalCardUnits) * donutC;
  const idleArc = (idleCount / totalCardUnits) * donutC;
  const frozenArc = (frozenCount / totalCardUnits) * donutC;

  // Oglet Agent Workload rows (matches Agentix "Work by agent")
  const agentWorkload: Array<{
    id: OgletAgentId;
    name: string;
    role: string;
    metric: string;
  }> = [
    {
      id: "cookie",
      name: "Cookie",
      role: "Pending reviews",
      metric: `${pendingProposals.length}`,
    },
    {
      id: "bean",
      name: "Bean",
      role: "Cards",
      metric: `${cards.length}/${MAX_SUB_CARDS}`,
    },
    {
      id: "pebble",
      name: "Pebble",
      role: "Bills",
      metric: `${tasks.length}`,
    },
    {
      id: "sun",
      name: "Sun",
      role: "Payment mode",
      metric: wallet ? wallet.turbo ? "Turbo" : "Ask first" : "-",
    },
    {
      id: "wobble",
      name: "Wobble",
      role: "Audit",
      metric: `${idleCount} idle`,
    },
  ];

  const needsMemo =
    selectedProposal &&
    (selectedProposal.actionType === "FREEZE_CARD" ||
      selectedProposal.actionType === "FREEZE_AND_SWEEP") &&
    Boolean(selectedCard);

  return (
    <div className="space-y-4">
      {/* Page Header: Reporting Month + Quick Actions */}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-1">
        <div>
          <p className="font-mono text-[11px] font-medium text-[var(--pe-muted)]">
            {reportingMonth} · Stellar Testnet
          </p>
          <h2 className="mt-0.5 text-2xl font-semibold tracking-tight text-[var(--pe-ink)] sm:text-[26px]">
            Dashboard
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button" onClick={() => onNavigateTab("wallet")}
            className="pe-press inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--pe-accent)] px-4 text-sm font-semibold text-[var(--pe-accent-ink)]">
            <Wallet size={16}/> Open wallet
          </button>
          <button
            type="button"
            disabled={busy || cards.length >= MAX_SUB_CARDS}
            onClick={onOpenNewCard}
            className="pe-press inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-card)] px-3.5 text-xs font-medium text-[var(--pe-ink)] hover:border-[var(--pe-accent)]/50 disabled:opacity-40"
          >
            <CreditCard size={15} weight="bold" />
            <span>Create demo card</span>
          </button>


          <StellarAllowanceButton />
        </div>
      </div>

      {walletPanel}
      <section className="grid grid-cols-2 gap-3 xl:grid-cols-5">
        {([
          ["Pending review", pendingProposals.length, "alerts"],
          ["Wallet assets", wallet?.balance ? 1 + (wallet.assets?.length ?? 0) : "-", "wallet"],
          ["Dedicated cards", cards.length + " / " + MAX_SUB_CARDS, "cards"],
          ["Healthy cards", healthyCount, "cards"],
          ["Bills & airtime", tasks.length, "bills"],
        ] as const).map(([label, value, tab], index) => (
          <button key={label} type="button" onClick={() => onNavigateTab(tab)}
            className={`pe-press rounded-[20px] p-4 text-left ${index === 0 ? "pe-focal-white" : index === 3 ? "pe-focal-emerald" : "pe-glass-panel"}`}>
            <span className="flex items-center justify-between gap-1 text-xs font-medium">{label}<ArrowRight size={15}/></span>
            <strong className="mt-2 block text-2xl tabular-nums">{value}</strong>
          </button>
        ))}
      </section>
      {/* ROW 2: 3-Panel Analytics Row (5 cols Trend / 3 cols Donut / 4 cols Oglet Agent Work) */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Confirmed XLM outflow (5 cols) */}
        <div className="pe-glass-panel flex flex-col justify-between rounded-[20px] p-5 lg:col-span-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-[var(--pe-ink)]">
                Recent PayEven activity (XLM)
              </h3>
              <p className="mt-0.5 font-mono text-sm font-semibold text-[var(--pe-ink)] tabular-nums">
                {wallet?.address ? formatXlm(activePoint.total) + " spent" : "Unavailable"}{" "}
                <span className="text-[11px] font-normal text-[var(--pe-muted)]">
                  · {activePoint.fullMonth}
                </span>
              </p>
            </div>

            <div
              role="group"
              aria-label="Chart range"
              className="inline-flex items-center gap-1 rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-0.5 text-[10px]"
            >
              {(["6m", "12m"] as const).map((range) => {
                const active = chartRange === range;
                return (
                  <button
                    key={range} aria-pressed={active}
                    type="button"
                    onClick={() => {
                      setChartRange(range);
                      setHoveredBar(null);
                    }}
                    className={`relative cursor-pointer min-h-11 min-w-11 rounded-lg px-2.5 py-1 font-mono font-semibold uppercase ${
                      active
                        ? "text-[var(--pe-invert-ink)]"
                        : "text-[var(--pe-muted)] hover:text-[var(--pe-ink)]"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="reviewDeskRangePill"
                        transition={{ duration: 0.16, ease: EASE_OUT }}
                        className="absolute inset-0 rounded-lg bg-[var(--pe-invert-bg)]"
                      />
                    )}
                    <span className="relative z-10">{range}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pe-flow mt-5">
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums">
              <span><i className="pe-in" /> Sent {formatXlm(activePoint.sent)}</span>
              <span><i className="pe-out" /> Swapped {formatXlm(activePoint.swapped)}</span>
            </div>
            <div className="mt-3 flex" role="group" aria-label="Monthly deposits and payments">
              {chartData.map((item, idx) => (
                <button type="button" key={item.fullMonth}
                  aria-pressed={item === activePoint}
                  aria-label={item.fullMonth + ", sent " + formatXlm(item.sent) + ", swapped " + formatXlm(item.swapped)}
                  onMouseEnter={() => setHoveredBar(idx)} onClick={() => setHoveredBar(idx)}
                  onFocus={() => setHoveredBar(idx)}
                  onKeyDown={e => {
                    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
                    e.preventDefault();
                    const target = e.key === "ArrowLeft" ? e.currentTarget.previousElementSibling : e.currentTarget.nextElementSibling;
                    if (target instanceof HTMLElement) target.focus();
                  }}>
                  <span aria-hidden="true">
                    <i className="pe-in" style={{transform: "scaleY(" + item.sent / peak + ")"}} />
                    <i className="pe-out" style={{transform: "scaleY(" + item.swapped / peak + ")"}} />
                  </span>
                  {chartRange === "12m" ? item.label[0] : item.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Card Health Donut (3 cols) */}
        <div className="pe-glass-panel flex flex-col justify-between rounded-[20px] p-5 lg:col-span-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-[var(--pe-ink)]">
              Card health (demo)
            </h3>
            <button
              type="button"
              onClick={() => onNavigateTab("cards")}
              className="cursor-pointer text-[11px] font-medium text-[var(--pe-accent)] hover:underline"
            >
              Deck
            </button>
          </div>

          <div className="my-3 flex items-center justify-center">
            <div className="relative flex h-[112px] w-[112px] items-center justify-center">
              <svg width="112" height="112" viewBox="0 0 112 112" className="-rotate-90">
                <circle
                  cx="56"
                  cy="56"
                  r={donutR}
                  fill="none"
                  stroke="var(--pe-subtle)"
                  strokeWidth="10"
                />
                <circle
                  cx="56"
                  cy="56"
                  r={donutR}
                  fill="none"
                  stroke="var(--chart-active)"
                  strokeWidth="10"
                  strokeDasharray={`${healthyArc} ${donutC}`}
                  strokeDashoffset="0"
                />
                {idleArc > 0 && (
                  <circle
                    cx="56"
                    cy="56"
                    r={donutR}
                    fill="none"
                    stroke="var(--chart-idle)"
                    strokeWidth="10"
                    strokeDasharray={`${idleArc} ${donutC}`}
                    strokeDashoffset={-healthyArc}
                  />
                )}
                {frozenArc > 0 && (
                  <circle
                    cx="56"
                    cy="56"
                    r={donutR}
                    fill="none"
                    stroke="var(--chart-frozen)"
                    strokeWidth="10"
                    strokeDasharray={`${frozenArc} ${donutC}`}
                    strokeDashoffset={-(healthyArc + idleArc)}
                  />
                )}
              </svg>
              <div className="absolute text-center">
                <p className="font-mono text-xl font-bold text-[var(--pe-ink)] tabular-nums">
                  {cards.length}
                </p>
                <p className="text-[10px] text-[var(--pe-muted)]">Cards</p>
              </div>
            </div>
          </div>

          <div className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-[var(--pe-muted)]">
                <span className="h-2 w-2 rounded-full bg-[var(--chart-active)]" />
                Active
              </span>
              <span className="font-mono font-semibold text-[var(--pe-ink)] tabular-nums">
                {healthyCount}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-[var(--pe-muted)]">
                <span className="h-2 w-2 rounded-full bg-[var(--chart-idle)]" />
                Idle watch
              </span>
              <span className="font-mono font-semibold text-[var(--pe-ink)] tabular-nums">
                {idleCount}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-[var(--pe-muted)]">
                <span className="h-2 w-2 rounded-full bg-[var(--chart-frozen)]" />
                Frozen
              </span>
              <span className="font-mono font-semibold text-[var(--pe-ink)] tabular-nums">
                {frozenCount}
              </span>
            </div>
          </div>
        </div>

        {/* Work by Oglet Agent (4 cols) */}
        <div className="pe-glass-panel flex flex-col justify-between rounded-[20px] p-5 lg:col-span-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-[var(--pe-ink)]">
              Work by your Bobs
            </h3>
            <button
              type="button"
              onClick={() => onNavigateTab("agents")}
              className="cursor-pointer text-[11px] font-medium text-[var(--pe-accent)] hover:underline"
            >
              Inspect crew
            </button>
          </div>

          <div className="mt-4 space-y-2.5">
            {agentWorkload.map((ag) => (
              <button
                key={ag.id}
                type="button"
                onClick={() => onChatWithAgent(ag.id)}
                className="group flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-1.5 py-1 text-left transition-colors hover:bg-[var(--pe-subtle)]"
              >
                <OgletFace agent={ag.id} size={22} />
                <span className="w-16 shrink-0 truncate text-xs font-medium text-[var(--pe-ink)]">
                  {ag.name}
                </span>
                <span className="flex-1 text-left text-xs text-[var(--pe-muted)]">{ag.role}</span>
                <span className="shrink-0 text-right font-mono text-[11px] font-semibold text-[var(--pe-muted)] tabular-nums group-hover:text-[var(--pe-ink)]">
                  {ag.metric}
                </span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* ROW 3: 3-Panel Live Workbench (Pending Queue / Action Preview / Evidence & Proof) */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Pending Queue (4 cols) */}
        <div className="pe-glass-panel flex flex-col justify-between rounded-[20px] p-4 lg:col-span-4">
          <div>
            <div className="flex items-center justify-between px-1 pb-3">
              <div>
                <h3 className="text-xs font-semibold text-[var(--pe-ink)]">
                  Pending queue
                </h3>
                <p className="text-[11px] text-[var(--pe-muted)]">
                  {pendingProposals.length} item
                  {pendingProposals.length === 1 ? "" : "s"} awaiting review
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab("alerts")}
                aria-label="Open full approvals queue"
                className="pe-press flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-[var(--pe-border-strong)] text-[var(--pe-muted)] hover:text-[var(--pe-ink)]"
              >
                <ArrowRight size={13} />
              </button>
            </div>

            {pendingProposals.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--pe-border-strong)] p-6 text-center">
                <p className="text-xs font-semibold text-[var(--pe-ink)]">
                  Queue clear
                </p>
                <p className="mt-1 text-[11px] text-[var(--pe-muted)]">
                  Run a fresh AI audit or simulate idle usage on any card.
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onRunScan()}
                  className="pe-press mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--pe-accent)] px-3 py-1.5 text-[11px] font-semibold text-[var(--pe-accent-ink)]"
                >
                  <Sparkle size={12} weight="fill" />
                  <span>Scan now</span>
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                {pendingProposals.slice(0, 4).map((prop) => {
                  const active = selectedProposal?.id === prop.id;
                  const linked = prop.cardId
                    ? cards.find((c) => c.id === prop.cardId)
                    : undefined;
                  const isTrial = Boolean(
                    prop.isFreeTrialAlert || linked?.isFreeTrial
                  );
                  return (
                    <button
                      key={prop.id}
                      type="button"
                      onClick={() => setSelectedProposalId(prop.id)}
                      className={`pe-press flex w-full cursor-pointer items-start gap-2.5 rounded-2xl p-3 text-left transition-all ${
                        active
                          ? "pe-focal-emerald"
                          : "border border-[var(--pe-border)] bg-[var(--pe-subtle)] text-[var(--pe-ink)] hover:border-[var(--pe-accent)]/40"
                      }`}
                    >
                      <OgletFace
                        agent={isTrial ? "cookie" : "wobble"}
                        size={24}
                        className="mt-0.5"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold">
                          {prop.title}
                        </p>
                        <p
                          className={`mt-0.5 text-[11px] ${
                            active ? "opacity-80" : "text-[var(--pe-muted)]"
                          }`}
                        >
                          {isTrial ? "Cookie · Trial Guard" : "Wobble · Idle Audit"}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Action Preview (5 cols) */}
        <div className="pe-glass-panel flex flex-col justify-between rounded-[20px] p-5 lg:col-span-5">
          {selectedProposal ? (
            <>
              <div>
                <div className="flex items-center justify-between gap-2 border-b border-[var(--pe-border)] pb-3">
                  <div>
                    <h3 className="text-xs font-semibold text-[var(--pe-ink)]">
                      Action preview
                    </h3>
                    <p className="text-[11px] text-[var(--pe-muted)]">
                      Review before executing on Testnet
                    </p>
                  </div>
                  <span className="rounded-lg bg-[var(--pe-accent-soft)] px-2 py-1 font-mono text-[10px] font-semibold text-[var(--pe-accent)]">
                    Pending
                  </span>
                </div>

                <div className="mt-4 flex items-start gap-3">
                  <OgletFace
                    agent={
                      selectedProposal.isFreeTrialAlert ? "cookie" : "wobble"
                    }
                    size={32}
                  />
                  <div className="min-w-0 flex-1">
                    <h4 className="text-sm font-semibold leading-snug text-[var(--pe-ink)]">
                      {selectedProposal.title}
                    </h4>
                    <p className="mt-1.5 text-xs leading-relaxed text-[var(--pe-muted)]">
                      {selectedProposal.reasoning}
                    </p>
                  </div>
                </div>

                {selectedProposal.cheaperAlternative && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--pe-border)] pt-3 text-xs">
                    <span className="text-[var(--pe-muted)]">
                      Cheaper swap:{" "}
                      <strong className="text-[var(--pe-ink)]">
                        {selectedProposal.cheaperAlternative.name}
                      </strong>
                    </span>
                    <span className="font-mono font-semibold text-[var(--pe-accent)] tabular-nums">
                      Demo savings{" "}
                      {formatNgn(
                        selectedProposal.cheaperAlternative.annualSavingsNgn
                      )}
                      /yr
                    </span>
                  </div>
                )}
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-[var(--pe-border)] pt-4">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onApproveProposal(selectedProposal)}
                  className="pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[var(--pe-accent)] px-4 py-2 text-xs font-semibold text-[var(--pe-accent-ink)] hover:opacity-90 disabled:opacity-50"
                >
                  <CheckCircle size={14} weight="bold" />
                  <span>{needsMemo ? "Cancel & sweep" : "Approve"}</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onRejectProposal(selectedProposal.id)}
                  className="pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--pe-border-strong)] px-3.5 py-2 text-xs font-medium text-[var(--pe-ink)] hover:bg-[var(--pe-subtle)] disabled:opacity-50"
                >
                  <XCircle size={14} />
                  <span>Dismiss</span>
                </button>
              </div>
            </>
          ) : (
            <div className="flex h-full flex-col items-center justify-center py-8 text-center">
              <OgletFace agent="sun" size={44} />
              <h4 className="mt-3 text-sm font-semibold text-[var(--pe-ink)]">
                All linked cards look healthy
              </h4>
              <p className="mt-1 max-w-xs text-xs text-[var(--pe-muted)]">
                {selectedCard
                  ? `Want to test live detection? Simulate 25 days idle on ${selectedCard.linkedService}.`
                  : "Issue a virtual card to start automated monitoring."}
              </p>
              {selectedCard && selectedCard.status !== "FROZEN" && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onSimulateIdleAndScan(selectedCard)}
                  className="pe-press mt-4 inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3.5 py-2 text-xs font-semibold text-[var(--pe-ink)] hover:border-[var(--pe-accent)]"
                >
                  <Sparkle size={13} weight="fill" className="text-[var(--pe-accent)]" />
                  <span>Simulate 25d idle on {selectedCard.linkedService}</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Evidence & Proof (3 cols) */}
        <div className="pe-glass-panel flex flex-col justify-between rounded-[20px] p-4 lg:col-span-3">
          <div>
            <h3 className="text-xs font-semibold text-[var(--pe-ink)]">
              Evidence &amp; proof
            </h3>
            <p className="text-[11px] text-[var(--pe-muted)]">
              Agent reasoning &amp; settlement target
            </p>

            {/* Concentric Segmented Tabs */}
            <div className="mt-3 grid grid-cols-3 gap-1 rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-1 text-[10px]">
              {(["overview", "stellar", "rules"] as const).map((tab) => {
                const active = evidenceTab === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setEvidenceTab(tab)}
                    className={`cursor-pointer rounded-lg py-1 font-medium capitalize transition-colors ${
                      active
                        ? "pe-focal-white font-semibold"
                        : "text-[var(--pe-muted)] hover:text-[var(--pe-ink)]"
                    }`}
                  >
                    {tab}
                  </button>
                );
              })}
            </div>

            <div className="mt-4 space-y-2.5 text-xs">
              {evidenceTab === "overview" && selectedCard && (
                <>
                  <div className="flex justify-between gap-2 border-b border-[var(--pe-border)] pb-2">
                    <span className="text-[var(--pe-muted)]">Service</span>
                    <span className="font-semibold text-[var(--pe-ink)]">
                      {selectedCard.linkedService}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 border-b border-[var(--pe-border)] pb-2">
                    <span className="text-[var(--pe-muted)]">Card</span>
                    <span className="font-mono text-[var(--pe-ink)]">
                      •••• {selectedCard.last4}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 border-b border-[var(--pe-border)] pb-2">
                    <span className="text-[var(--pe-muted)]">30d usage</span>
                    <span className="font-mono text-[var(--pe-ink)] tabular-nums">
                      {selectedCard.activity.sessionsLast30d}{" "}
                      {selectedCard.activity.sessionsLast30d === 1
                        ? "session"
                        : "sessions"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--pe-muted)]">Held balance</span>
                    <span className="font-mono font-semibold text-[var(--pe-accent)] tabular-nums">
                      Demo {formatNgn(selectedCard.allocatedBalanceNgn)}
                    </span>
                  </div>
                </>
              )}

              {evidenceTab === "stellar" && (
                <>
                  <div className="flex justify-between gap-2 border-b border-[var(--pe-border)] pb-2">
                    <span className="text-[var(--pe-muted)]">Network</span>
                    <span className="font-mono text-[var(--pe-ink)]">
                      Stellar Testnet
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 border-b border-[var(--pe-border)] pb-2">
                    <span className="text-[var(--pe-muted)]">PayEven wallet</span>
                    <span className="select-all break-all font-mono">{wallet?.address ?? "Unavailable"}</span>
                  </div>
                </>
              )}

              {evidenceTab === "rules" && (
                <>
                  <div className="flex justify-between gap-2 border-b border-[var(--pe-border)] pb-2">
                    <span className="text-[var(--pe-muted)]">Idle limit</span>
                    <span className="font-mono text-[var(--pe-ink)]">
                      {selectedCard?.inactivityThresholdDays ?? 14} days
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 border-b border-[var(--pe-border)] pb-2">
                    <span className="text-[var(--pe-muted)]">Autonomy</span>
                    <span className="font-mono text-[var(--pe-ink)]">
                      {wallet ? wallet.turbo ? "Turbo" : "Ask first" : "Unavailable"}
                    </span>
                  </div>

                </>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              onChatWithAgent(
                selectedProposal?.isFreeTrialAlert ? "cookie" : "wobble"
              )
            }
            className="pe-press mt-4 inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] py-2 text-[11px] font-semibold text-[var(--pe-ink)] hover:border-[var(--pe-accent)]"
          >
            <ChatCircleDots size={13} weight="fill" className="text-[var(--pe-accent)]" />
            <span>Ask Bob about this</span>
          </button>
        </div>
      </section>
    </div>
  );
}
