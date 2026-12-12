"use client";

import { OgletFace, type OgletAgentId } from "./OgletFace";
export { OgletFace, type OgletAgentId, type BobMood } from "./OgletFace";
import { motion, useReducedMotion } from "motion/react";
import { ArrowUpRight } from "@phosphor-icons/react";
import { MAX_SUB_CARDS, type DashboardSnapshot } from "@payfair/shared";

interface OgletAgentCrewProps {
  snapshot: DashboardSnapshot;
  busy: boolean;
  onNavigateTab: (tab: "cards" | "alerts" | "bills" | "yield") => void;
  onRunScan: () => Promise<void>;
}

export function OgletAgentCrew({
  snapshot,
  busy,
  onNavigateTab,
  onRunScan,
}: OgletAgentCrewProps) {
  const reduceMotion = useReducedMotion();
  const { vault, cards, tasks, proposals } = snapshot;

  const pendingAlerts = proposals.filter(
    (p) => p.status === "PENDING_APPROVAL"
  ).length;
  const trialCount = cards.filter((c) => c.isFreeTrial && c.status !== "FROZEN").length;
  const activeCards = cards.filter((c) => c.status !== "FROZEN").length;
  const scheduledBills = tasks.filter((t) => t.status !== "COMPLETED").length;

  const agents: Array<{
    id: OgletAgentId;
    name: string;
    role: string;
    accentColor: string;
    metric: string;
    actionLabel: string;
    onClick: () => void;
  }> = [
    {
      id: "cookie",
      name: "Cookie",
      role: "Trial Guard",
      accentColor: "#D99B00",
      metric:
        pendingAlerts > 0
          ? `${pendingAlerts} alert${pendingAlerts === 1 ? "" : "s"} waiting`
          : `${trialCount} trial${trialCount === 1 ? "" : "s"} watched`,
      actionLabel: "Review alerts",
      onClick: () => onNavigateTab("alerts"),
    },
    {
      id: "bean",
      name: "Bean",
      role: "Card Mint",
      accentColor: "#1646F5",
      metric: `${activeCards}/${MAX_SUB_CARDS} active cards`,
      actionLabel: "Manage cards",
      onClick: () => onNavigateTab("cards"),
    },
    {
      id: "pebble",
      name: "Pebble",
      role: "Bill Pilot",
      accentColor: "#F2542D",
      metric: `${scheduledBills} scheduled · ${tasks.length} total`,
      actionLabel: "Open bills",
      onClick: () => onNavigateTab("bills"),
    },
    {
      id: "sun",
      name: "Sun",
      role: "Yield Scout",
      accentColor: "#A6A2FF",
      metric: `${vault.yieldApy}% APY on Stellar`,
      actionLabel: "View yield",
      onClick: () => onNavigateTab("yield"),
    },
    {
      id: "wobble",
      name: "Wobble",
      role: "Spend Auditor",
      accentColor: "#C84B93",
      metric: busy ? "Scanning cards..." : "Checks 14d idle limit",
      actionLabel: "Run audit",
      onClick: () => void onRunScan(),
    },
  ];

  return (
    <section aria-label="PayEven Bobs">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold tracking-tight text-[var(--pe-ink)]">
            Your Bobs
          </h2>
          <span className="text-xs text-[var(--pe-muted)]">
            Your payment crew watching cards, trials, bills, and Multi-Chain Yield
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {agents.map((agent) => (
          <motion.button
            key={agent.id}
            type="button"
            disabled={busy && agent.id === "wobble"}
            onClick={agent.onClick}
            whileHover={reduceMotion ? undefined : { y: -2 }}
            whileTap={reduceMotion ? undefined : { scale: 0.985 }}
            transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
            className="group flex cursor-pointer flex-col justify-between rounded-2xl border border-[var(--pe-border-strong)] bg-[var(--pe-card)] p-4 text-left transition-colors hover:border-[var(--pe-ink)]/30 disabled:opacity-50"
          >
            <div className="flex items-start justify-between gap-2">
              <OgletFace agent={agent.id} size={36} />
              <ArrowUpRight
                size={15}
                className="text-[var(--pe-muted)] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[var(--pe-ink)]"
              />
            </div>

            <div className="mt-3">
              <div className="flex items-center gap-1.5">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: agent.accentColor }}
                  aria-hidden="true"
                />
                <span className="text-sm font-semibold text-[var(--pe-ink)]">
                  {agent.name}
                </span>
                <span className="text-xs text-[var(--pe-muted)]">
                  {agent.role}
                </span>
              </div>
              <p className="mt-1 font-mono text-xs font-medium text-[var(--pe-ink)] tabular-nums">
                {agent.metric}
              </p>
            </div>
          </motion.button>
        ))}
      </div>
    </section>
  );
}
