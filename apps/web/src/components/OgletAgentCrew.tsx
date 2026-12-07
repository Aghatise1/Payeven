"use client";

import { useEffect, useRef } from "react";
import { motion, useReducedMotion } from "motion/react";
import { ArrowUpRight } from "@phosphor-icons/react";
import { MAX_SUB_CARDS, type DashboardSnapshot } from "@payfair/shared";

export type OgletAgentId = "cookie" | "bean" | "pebble" | "sun" | "wobble";

interface OgletFaceProps {
  agent: OgletAgentId;
  size?: number;
  className?: string;
}

/**
 * Single Oglet SVG agent face. Eyes track the pointer on movement only —
 * zero idle looping animations.
 */
export function OgletFace({ agent, size = 40, className = "" }: OgletFaceProps) {
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const pupils = [...svg.querySelectorAll<SVGCircleElement>("[data-pupil]")];
    const onMove = (e: PointerEvent) => {
      const rect = svg.getBoundingClientRect();
      if (!rect.width) return;
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;
      const dist = Math.hypot(dx, dy) || 1;
      const reach = 2.6;
      const ox = (dx / dist) * Math.min(reach, dist / 55);
      const oy = (dy / dist) * Math.min(reach, dist / 55);
      for (const p of pupils) {
        const bx = Number(p.dataset.bx || 0);
        const by = Number(p.dataset.by || 0);
        p.setAttribute("cx", (bx + ox).toFixed(2));
        p.setAttribute("cy", (by + oy).toFixed(2));
      }
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, []);

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 64 64"
      width={size}
      height={size}
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {agent === "cookie" && (
        <g transform="translate(32 32)">
          <path
            d="M0-26 C6-28 11-23 16-21 C22-19 25-13 24-7 C27-2 26 5 22 10 C23 16 18 22 12 22 C7 26 0 27 -5 24 C-11 26 -18 23 -20 17 C-25 13 -27 6 -24 0 C-27-6 -24-13 -19-17 C-17-23 -10-26 -4-24 Z"
            fill="#F0B90B"
          />
          <circle cx="-8" cy="-4" r="6.5" fill="#FFFFFF" />
          <circle cx="8" cy="-4" r="6.2" fill="#FFFFFF" />
          <circle data-pupil="" data-bx="-8" data-by="-4" cx="-8" cy="-4" r="3.2" fill="#141218" />
          <circle data-pupil="" data-bx="8" data-by="-4" cx="8" cy="-4" r="3" fill="#141218" />
          <path d="M-5 8 Q0 12 6 8" fill="none" stroke="#141218" strokeWidth="2.2" strokeLinecap="round" />
        </g>
      )}

      {agent === "bean" && (
        <g transform="translate(32 32)">
          <rect x="-18" y="-27" width="36" height="54" rx="18" fill="#1646F5" />
          <circle cx="-7" cy="-5" r="6.2" fill="#FFFFFF" />
          <circle cx="7" cy="-5" r="6.2" fill="#FFFFFF" />
          <circle data-pupil="" data-bx="-7" data-by="-5" cx="-7" cy="-5" r="3.1" fill="#141218" />
          <circle data-pupil="" data-bx="7" data-by="-5" cx="7" cy="-5" r="3.1" fill="#141218" />
          <path d="M-5 7 Q0 11 5 7" fill="none" stroke="#141218" strokeWidth="2.1" strokeLinecap="round" />
        </g>
      )}

      {agent === "pebble" && (
        <g transform="translate(32 34)">
          <ellipse rx="27" ry="22" fill="#F2542D" />
          <circle cx="-8" cy="-4" r="6.8" fill="#FFFFFF" />
          <circle cx="9" cy="-4" r="6.8" fill="#FFFFFF" />
          <circle data-pupil="" data-bx="-8" data-by="-4" cx="-8" cy="-4" r="3.4" fill="#141218" />
          <circle data-pupil="" data-bx="9" data-by="-4" cx="9" cy="-4" r="3.4" fill="#141218" />
          <path d="M-5 7 Q0 12 6 7" fill="none" stroke="#141218" strokeWidth="2.2" strokeLinecap="round" />
        </g>
      )}

      {agent === "sun" && (
        <g transform="translate(32 32)">
          <path
            d="M0-28 L8-14 L24-12 L14 0 L20 18 L5 14 L0 26 L-7 14 L-22 18 L-15 0 L-25-12 L-8-14 Z"
            fill="#A6A2FF"
            strokeLinejoin="round"
          />
          <circle cx="0" cy="-2" r="9" fill="#FFFFFF" />
          <circle data-pupil="" data-bx="0" data-by="-2" cx="0" cy="-2" r="4.5" fill="#141218" />
          <path d="M-4 11 Q0 14 4 11" fill="none" stroke="#141218" strokeWidth="2" strokeLinecap="round" />
        </g>
      )}

      {agent === "wobble" && (
        <g transform="translate(32 33)">
          <path
            d="M-20-16 C-12-26 8-26 17-16 C27-8 27 8 18 17 C10 24 -8 25 -19 18 C-27 11 -27-7 -20-16 Z"
            fill="#E879B9"
          />
          <circle cx="-7" cy="-3" r="6.5" fill="#FFFFFF" />
          <circle cx="8" cy="-3" r="6.5" fill="#FFFFFF" />
          <circle data-pupil="" data-bx="-7" data-by="-3" cx="-7" cy="-3" r="3.2" fill="#141218" />
          <circle data-pupil="" data-bx="8" data-by="-3" cx="8" cy="-3" r="3.2" fill="#141218" />
          <path d="M-4 8 Q0 11 4 8" fill="none" stroke="#141218" strokeWidth="2.1" strokeLinecap="round" />
        </g>
      )}
    </svg>
  );
}

interface OgletAgentCrewProps {
  snapshot: DashboardSnapshot;
  busy: boolean;
  onNavigateTab: (tab: "cards" | "alerts" | "bills" | "yield") => void;
  onRunScan: () => Promise<void>;
}

/**
 * Playful Oglet AI payment agents strip.
 * Flat single-level modular tiles, concentric radius (16px outer, 16px padding -> 8px inner),
 * purposeful Framer Motion hover/tap response only (no looping idle animations).
 */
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
    <section aria-label="Oglet AI payment agents">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold tracking-tight text-[var(--pe-ink)]">
            Oglet Agents
          </h2>
          <span className="text-xs text-[var(--pe-muted)]">
            Your payment crew watching cards, trials, bills, and Stellar yield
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
