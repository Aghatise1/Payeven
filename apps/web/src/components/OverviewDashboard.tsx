"use client";
import { StellarAllowanceButton } from "./StellarAllowance";

import { useMemo, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  ArrowRight,
  Bell,
  ChatCircleDots,
  CheckCircle,
  Coins,
  CreditCard,
  Plus,
  ShieldCheck,
  Sparkle,
  TrendUp,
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
  onTopUp: () => Promise<void>;
  onOpenNewCard: () => void;
  onRunScan: () => Promise<void>;
  onApproveProposal: (proposal: AgentProposal) => void;
  onRejectProposal: (proposalId: string) => Promise<void>;
  onChatWithAgent: (agent: OgletAgentId) => void;
  onNavigateTab: (
    tab: "cards" | "alerts" | "bills" | "yield" | "chat" | "agents"
  ) => void;
  onSimulateIdleAndScan: (card: VirtualSubCard) => Promise<void>;
}

type ChartRange = "6m" | "12m";
type EvidenceTab = "overview" | "stellar" | "rules";

const EASE_OUT: [number, number, number, number] = [0.23, 1, 0.32, 1];

export function OverviewDashboard({
  snapshot,
  busy,
  onTopUp,
  onOpenNewCard,
  onRunScan,
  onApproveProposal,
  onRejectProposal,
  onChatWithAgent,
  onNavigateTab,
  onSimulateIdleAndScan,
}: OverviewDashboardProps) {
  const reduceMotion = useReducedMotion();
  const { vault, cards, tasks, proposals } = snapshot;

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

  const allocatedCardsTotal = cards.reduce(
    (acc, c) => acc + c.allocatedBalanceNgn,
    0
  );
  const totalTreasury =
    vault.mainBalanceNgn + vault.yieldBalanceNgn + allocatedCardsTotal;

  const frozenCount = cards.filter((c) => c.status === "FROZEN").length;
  const idleCount = cards.filter(
    (c) =>
      c.status !== "FROZEN" &&
      c.activity.daysInactive >= c.inactivityThresholdDays
  ).length;
  const healthyCount = Math.max(0, cards.length - frozenCount - idleCount);
  const budgetPct = Math.min(
    100,
    Math.round((allocatedCardsTotal / Math.max(1, totalTreasury)) * 100)
  );


  const chartData = useMemo(() => {
    const count = chartRange === "6m" ? 6 : 12;
    const now = new Date();
    return Array.from({ length: count }, (_, index) => {
      const month = new Date(now.getFullYear(), now.getMonth() - count + index + 1, 1);
      let incoming = 0, outgoing = 0;
      for (const tx of snapshot.transactions) {
        const date = new Date(tx.createdAt);
        if (tx.status === "BLOCKED" || date.getFullYear() !== month.getFullYear() ||
            date.getMonth() !== month.getMonth()) continue;
        if (tx.kind === "VAULT_FUND") incoming += tx.amountNgn;
        if (tx.kind === "CARD_CHARGE" || tx.kind === "TASK_BATCH_PAYOUT") outgoing += tx.amountNgn;
      }
      return { incoming, outgoing, total: incoming - outgoing,
        label: month.toLocaleDateString("en-US", { month: "short" }),
        fullMonth: month.toLocaleDateString("en-US", { month: "long", year: "numeric" }) };
    });
  }, [chartRange, snapshot.transactions]);

  const peak = Math.max(1, ...chartData.flatMap(d => [d.incoming, d.outgoing]));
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
    pct: number;
    secondaryPct: number;
    metric: string;
    color: string;
  }> = [
    {
      id: "cookie",
      name: "Cookie",
      role: "Trials",
      pct: Math.min(82, 24 + pendingProposals.length * 16),
      secondaryPct: 14,
      metric: `${pendingProposals.length}`,
      color: "#F0B90B",
    },
    {
      id: "bean",
      name: "Bean",
      role: "Cards",
      pct: Math.round((cards.length / MAX_SUB_CARDS) * 78),
      secondaryPct: 12,
      metric: `${cards.length}/${MAX_SUB_CARDS}`,
      color: "#93939f",
    },
    {
      id: "pebble",
      name: "Pebble",
      role: "Bills",
      pct: Math.min(76, 22 + tasks.length * 18),
      secondaryPct: 10,
      metric: `${tasks.length}`,
      color: "#F2542D",
    },
    {
      id: "sun",
      name: "Sun",
      role: "Yield",
      pct: 68,
      secondaryPct: 16,
      metric: `${vault.yieldApy}%`,
      color: "#b7b7c2",
    },
    {
      id: "wobble",
      name: "Wobble",
      role: "Audit",
      pct: Math.min(72, 26 + idleCount * 18),
      secondaryPct: 12,
      metric: `${idleCount} idle`,
      color: "#E879B9",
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
            {reportingMonth} · {snapshot.systemMeta.stellarNetwork}
          </p>
          <h2 className="mt-0.5 text-2xl font-semibold tracking-tight text-[var(--pe-ink)] sm:text-[26px]">
            Dashboard
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void onTopUp()}
            className="pe-press inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-card)] px-3.5 text-xs font-medium text-[var(--pe-ink)] hover:border-[var(--pe-accent)]/50 disabled:opacity-50"
          >
            <Plus size={14} weight="bold" />
            <span>Add ₦100k</span>
          </button>

          <button
            type="button"
            disabled={busy || cards.length >= MAX_SUB_CARDS}
            onClick={onOpenNewCard}
            className="pe-press inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-card)] px-3.5 text-xs font-medium text-[var(--pe-ink)] hover:border-[var(--pe-accent)]/50 disabled:opacity-40"
          >
            <CreditCard size={15} weight="bold" />
            <span>Issue Card</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab("chat")}
            className="pe-press inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl bg-[var(--pe-accent)] px-4 text-xs font-semibold text-[var(--pe-accent-ink)] hover:opacity-90"
          >
            <ChatCircleDots size={15} weight="fill" />
            <span>Ask Bob</span>
          </button>
          <StellarAllowanceButton />
        </div>
      </div>

      {/* First-Time Quick Start (only shown when account is completely empty; zero fake data) */}
      {totalTreasury === 0 && cards.length === 0 && tasks.length === 0 && (
        <section
          aria-label="Getting started with PayEven"
          className="pe-glass-panel rounded-[20px] p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[var(--pe-ink)]">
                Welcome to PayEven — start in 3 quick steps
              </h3>
              <p className="mt-0.5 text-xs text-[var(--pe-muted)]">
                Simulated Naira balances &amp; cards stay separate from public Testnet crypto wallets.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void onTopUp()}
                className="pe-press inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl bg-[var(--pe-accent)] px-3.5 text-xs font-semibold text-[var(--pe-accent-ink)] disabled:opacity-50"
              >
                <Plus size={13} weight="bold" />
                <span>1. Add test funds</span>
              </button>
              <button
                type="button"
                onClick={onOpenNewCard}
                className="pe-press inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3.5 text-xs font-medium text-[var(--pe-ink)] hover:border-[var(--pe-accent)]"
              >
                <CreditCard size={14} weight="bold" />
                <span>2. Create first card</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab("chat")}
                className="pe-press inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3.5 text-xs font-medium text-[var(--pe-ink)] hover:border-[var(--pe-accent)]"
              >
                <ChatCircleDots size={14} weight="fill" />
                <span>3. Ask Bob</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {/* ROW 1: 5-Column Agentix Focal KPI Strip (Solid White Tile 1 + Smoked Glass + Vivid Emerald Tile 4) */}
      <section
        aria-label="Key treasury metrics"
        className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-5"
      >
        {/* Tile 1: SOLID CRISP WHITE FOCAL ANCHOR */}
        <button
          type="button"
          onClick={() => onNavigateTab("alerts")}
          className="pe-focal-white pe-press flex cursor-pointer flex-col justify-between rounded-[20px] p-4 text-left"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium opacity-75">
              <Bell size={14} weight="bold" />
              <span>Pending review</span>
            </span>
            <ArrowRight size={13} className="opacity-50" />
          </div>
          <div className="mt-3 flex items-end justify-between gap-2">
            <div>
              <p className="font-mono text-2xl font-bold tracking-tight tabular-nums">
                {pendingProposals.length}
              </p>
              <p className="mt-0.5 text-[11px] opacity-65">
                vs 14d idle rule
              </p>
            </div>
            <div className="flex items-end gap-1 pb-0.5" aria-hidden="true">
              {[42, 76, 56, 30, 64].map((h, i) => (
                <span
                  key={i}
                  className="w-1.5 rounded-sm bg-current opacity-80"
                  style={{ height: `${Math.round(h * 0.28)}px` }}
                />
              ))}
            </div>
          </div>
        </button>

        {/* Tile 2: Total Treasury (Smoked Glass) */}
        <div className="pe-glass-panel flex flex-col justify-between rounded-[20px] p-4">
          <div className="flex items-center gap-1.5 text-xs text-[var(--pe-muted)]">
            <Wallet size={14} weight="bold" className="text-[var(--pe-accent)]" />
            <span>Total balance</span>
          </div>
          <div className="mt-3">
            <p className="font-mono text-xl font-semibold tracking-tight text-[var(--pe-ink)] tabular-nums">
              {formatNgn(totalTreasury)}
            </p>
            <p className="mt-1 inline-flex items-center gap-1 text-[11px] text-[var(--pe-accent)] tabular-nums">
              <TrendUp size={11} weight="bold" />
              <span>+{formatNgn(vault.totalSavedNgn)} saved vs Nov</span>
            </p>
          </div>
        </div>

        {/* Tile 3: Main Vault Cash (Smoked Glass) */}
        <div className="pe-glass-panel flex flex-col justify-between rounded-[20px] p-4">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-[var(--pe-muted)]">
              <ShieldCheck size={14} weight="bold" className="shrink-0 text-[var(--pe-accent)]" />
              <span>Available</span>
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={() => void onTopUp()}
              className="pe-press inline-flex min-h-8 shrink-0 cursor-pointer items-center whitespace-nowrap rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-2.5 py-1 font-mono text-[11px] font-semibold text-[var(--pe-ink)] hover:border-[var(--pe-accent)] disabled:opacity-50"
            >
              +₦100k
            </button>
          </div>
          <div className="mt-3">
            <p className="font-mono text-xl font-semibold tracking-tight text-[var(--pe-ink)] tabular-nums">
              {formatNgn(vault.mainBalanceNgn)}
            </p>
            <p className="mt-1 text-[11px] text-[var(--pe-muted)] tabular-nums">
              Ready for cards &amp; bills
            </p>
          </div>
        </div>

        {/* Tile 4: Yield */}
        <button
          type="button"
          onClick={() => onNavigateTab("yield")}
          className="pe-focal-emerald pe-press flex cursor-pointer flex-col justify-between rounded-[20px] p-4 text-left"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold opacity-85">
              <Coins size={14} weight="bold" />
              <span>Yield</span>
            </span>
            <span className="font-mono text-[10px] font-bold opacity-80">
              {vault.yieldApy}% APY
            </span>
          </div>
          <div className="mt-3 flex items-end justify-between gap-2">
            <div>
              <p className="font-mono text-xl font-bold tracking-tight tabular-nums">
                {formatNgn(vault.yieldBalanceNgn)}
              </p>
              <p className="mt-0.5 font-mono text-[11px] font-semibold opacity-80 tabular-nums">
                +{formatNgn(vault.estimatedAnnualYieldNgn)}/yr estimated
              </p>
            </div>
            <div className="grid grid-cols-3 gap-0.5 pb-1 opacity-70" aria-hidden="true">
              {Array.from({ length: 9 }, (_, i) => (
                <span key={i} className="h-1.5 w-1.5 rounded-[2px] bg-current" />
              ))}
            </div>
          </div>
        </button>

        {/* Tile 5: Card Budget Allocation (Smoked Glass) */}
        <div className="pe-glass-panel flex flex-col justify-between rounded-[20px] p-4">
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--pe-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <CreditCard size={14} weight="bold" className="text-[#F0B90B]" />
              <span>Card budget</span>
            </span>
            <span className="font-mono text-[11px] text-[var(--pe-ink)] tabular-nums">
              {cards.length}/{MAX_SUB_CARDS}
            </span>
          </div>
          <div className="mt-3">
            <p className="font-mono text-lg font-semibold tracking-tight text-[var(--pe-ink)] tabular-nums">
              {formatNgn(allocatedCardsTotal)}
            </p>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--pe-subtle)]">
              <div
                className="h-full rounded-full bg-[var(--pe-accent)]"
                style={{ width: `${budgetPct}%` }}
              />
            </div>
          </div>
        </div>
      </section>

      {/* ROW 2: 3-Panel Analytics Row (5 cols Trend / 3 cols Donut / 4 cols Oglet Agent Work) */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Yield & Savings Trend (5 cols) */}
        <div className="pe-glass-panel flex flex-col justify-between rounded-[20px] p-5 lg:col-span-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-[var(--pe-ink)]">
                Cash flow · {snapshot.transactions.length} {snapshot.transactions.length === 1 ? "record" : "records"}
              </h3>
              <p className="mt-0.5 font-mono text-sm font-semibold text-[var(--pe-ink)] tabular-nums">
                Net {formatNgn(activePoint.total)}{" "}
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
              <span><i className="pe-in" /> In {formatNgn(activePoint.incoming)}</span>
              <span><i className="pe-out" /> Out {formatNgn(activePoint.outgoing)}</span>
            </div>
            <div className="mt-3 flex" role="group" aria-label="Monthly deposits and payments">
              {chartData.map((item, idx) => (
                <button type="button" key={item.fullMonth}
                  aria-pressed={item === activePoint}
                  aria-label={item.fullMonth + ", in " + formatNgn(item.incoming) + ", out " + formatNgn(item.outgoing)}
                  onMouseEnter={() => setHoveredBar(idx)} onClick={() => setHoveredBar(idx)}
                  onFocus={() => setHoveredBar(idx)}
                  onKeyDown={e => {
                    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
                    e.preventDefault();
                    const target = e.key === "ArrowLeft" ? e.currentTarget.previousElementSibling : e.currentTarget.nextElementSibling;
                    if (target instanceof HTMLElement) target.focus();
                  }}>
                  <span aria-hidden="true">
                    <i className="pe-in" style={{transform: "scaleY(" + item.incoming / peak + ")"}} />
                    <i className="pe-out" style={{transform: "scaleY(" + item.outgoing / peak + ")"}} />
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
              Card health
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
                <div className="flex h-2 flex-1 overflow-hidden rounded-full bg-[var(--pe-subtle)]">
                  <div
                    className="h-full rounded-l-full"
                    style={{ width: `${ag.pct}%`, backgroundColor: ag.color }}
                  />
                  <div
                    className="h-full opacity-45"
                    style={{
                      width: `${ag.secondaryPct}%`,
                      backgroundColor: "#b7b7c2",
                    }}
                  />
                </div>
                <span className="w-11 shrink-0 text-right font-mono text-[11px] font-semibold text-[var(--pe-muted)] tabular-nums group-hover:text-[var(--pe-ink)]">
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
                      Save{" "}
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
                      {formatNgn(selectedCard.allocatedBalanceNgn)}
                    </span>
                  </div>
                </>
              )}

              {evidenceTab === "stellar" && (
                <>
                  <div className="flex justify-between gap-2 border-b border-[var(--pe-border)] pb-2">
                    <span className="text-[var(--pe-muted)]">Network</span>
                    <span className="font-mono text-[var(--pe-ink)]">
                      {snapshot.systemMeta.stellarNetwork}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 border-b border-[var(--pe-border)] pb-2">
                    <span className="text-[var(--pe-muted)]">Yield APY</span>
                    <span className="font-mono font-semibold text-[var(--pe-accent)]">
                      {vault.yieldApy}%
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--pe-muted)]">Vault</span>
                    <span className="font-mono text-[11px] text-[var(--pe-ink)]">
                      {vault.yieldVaultPublicKey.slice(0, 6)}...
                      {vault.yieldVaultPublicKey.slice(-4)}
                    </span>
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
                      {vault.autonomyMode === "TURBO" ? "Signed Turbo" : "Ask-First"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--pe-muted)]">Auto-sweep</span>
                    <span className="font-mono text-[var(--pe-accent)]">
                      Enabled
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
