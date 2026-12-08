"use client";

import { useEffect, useRef } from "react";
import { motion, useReducedMotion } from "motion/react";
import { ArrowUpRight } from "@phosphor-icons/react";
import { MAX_SUB_CARDS, type DashboardSnapshot } from "@payfair/shared";

export type OgletAgentId = "cookie" | "bean" | "pebble" | "sun" | "wobble";
export type BobMood =
  | "neutral"
  | "happy"
  | "listening"
  | "thinking"
  | "concerned";

interface OgletFaceProps {
  agent: OgletAgentId;
  size?: number;
  mood?: BobMood;
  /** Optional viewport coordinate to look at (e.g., composer/keyboard while typing). */
  lookAt?: { x: number; y: number } | null;
  className?: string;
  trackPointer?: boolean;
}

function renderMouthAndBrows(mood: BobMood, isCyclops: boolean) {
  if (mood === "happy") {
    return (
      <>
        <path
          d={isCyclops ? "M-6 9 Q0 16 6 9" : "M-7 6 Q0 14 7 6"}
          fill="none"
          stroke="#141218"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <ellipse cx="-12" cy="5" rx="3" ry="1.8" fill="#141218" opacity="0.14" />
        <ellipse cx="12" cy="5" rx="3" ry="1.8" fill="#141218" opacity="0.14" />
      </>
    );
  }
  if (mood === "concerned") {
    return (
      <>
        {!isCyclops ? (
          <>
            <path d="M-13 -12 L-5 -10" stroke="#141218" strokeWidth="2" strokeLinecap="round" />
            <path d="M13 -12 L5 -10" stroke="#141218" strokeWidth="2" strokeLinecap="round" />
          </>
        ) : (
          <path d="M-6 -14 Q0 -11 6 -14" fill="none" stroke="#141218" strokeWidth="2" strokeLinecap="round" />
        )}
        <path
          d={isCyclops ? "M-5 13 Q0 9 5 13" : "M-6 11 Q0 6 6 11"}
          fill="none"
          stroke="#141218"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </>
    );
  }
  if (mood === "thinking") {
    return (
      <>
        {!isCyclops ? (
          <>
            <path d="M-12 -12 L-4 -12" stroke="#141218" strokeWidth="1.9" strokeLinecap="round" />
            <path d="M4 -14 Q8 -16 13 -13" fill="none" stroke="#141218" strokeWidth="1.9" strokeLinecap="round" />
          </>
        ) : (
          <path d="M-5 -14 Q0 -17 5 -14" fill="none" stroke="#141218" strokeWidth="1.9" strokeLinecap="round" />
        )}
        <circle
          cx="1"
          cy={isCyclops ? 12 : 9}
          r="2.4"
          fill="none"
          stroke="#141218"
          strokeWidth="2"
        />
      </>
    );
  }
  if (mood === "listening") {
    return (
      <path
        d={isCyclops ? "M-4 11 Q0 13 4 11" : "M-4 8 Q0 10.5 4 8"}
        fill="none"
        stroke="#141218"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
    );
  }
  return (
    <path
      d={isCyclops ? "M-4 11 Q0 14 4 11" : "M-5 7.5 Q0 11.5 6 7.5"}
      fill="none"
      stroke="#141218"
      strokeWidth="2.2"
      strokeLinecap="round"
    />
  );
}

/**
 * Expressive Bob SVG face.
 * Tracks pointer movement across ALL 5 Bob kinds, looks toward `lookAt` (e.g.
 * the composer/keyboard while typing), and adapts facial expression to `mood`.
 */
export function OgletFace({
  agent,
  size = 40,
  mood = "neutral",
  lookAt = null,
  className = "",
  trackPointer = true,
}: OgletFaceProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const pupils = svg.querySelectorAll<SVGCircleElement>("[data-pupil]");
    const movePupilsTo = (targetX: number, targetY: number) => {
      if (pupils.length === 0) return;
      const rect = svg.getBoundingClientRect();
      if (!rect.width) return;
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = targetX - cx;
      const dy = targetY - cy;
      const dist = Math.hypot(dx, dy) || 1;
      const reach = 3.0;
      const ox = (dx / dist) * Math.min(reach, dist / 42);
      const oy = (dy / dist) * Math.min(reach, dist / 42);
      pupils.forEach((p) => {
        const bx = Number(p.dataset.bx || 0);
        const by = Number(p.dataset.by || 0);
        p.setAttribute("cx", (bx + ox).toFixed(2));
        p.setAttribute("cy", (by + oy).toFixed(2));
      });
    };

    // If explicitly looking at a target (e.g. keyboard/composer) or thinking, position eyes immediately
    if (lookAt) {
      movePupilsTo(lookAt.x, lookAt.y);
    } else if (mood === "thinking") {
      const rect = svg.getBoundingClientRect();
      if (rect.width) {
        movePupilsTo(rect.left + rect.width + 120, rect.top - 90);
      }
    }

    if (!trackPointer) return;
    let frame = 0;
    let point = { x: 0, y: 0 };
    const onMove = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      point = { x: event.clientX, y: event.clientY };
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        movePupilsTo(point.x, point.y);
      });
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
    };
  }, [agent, lookAt, mood, trackPointer]);

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 64 64"
      width={size}
      height={size}
      data-mood={mood}
      data-bob={agent}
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
          {renderMouthAndBrows(mood, false)}
        </g>
      )}

      {agent === "bean" && (
        <g transform="translate(32 32)">
          <rect x="-18" y="-27" width="36" height="54" rx="18" fill="#1646F5" />
          <circle cx="-7" cy="-5" r="6.2" fill="#FFFFFF" />
          <circle cx="7" cy="-5" r="6.2" fill="#FFFFFF" />
          <circle data-pupil="" data-bx="-7" data-by="-5" cx="-7" cy="-5" r="3.1" fill="#141218" />
          <circle data-pupil="" data-bx="7" data-by="-5" cx="7" cy="-5" r="3.1" fill="#141218" />
          {renderMouthAndBrows(mood, false)}
        </g>
      )}

      {agent === "pebble" && (
        <g transform="translate(32 34)">
          <ellipse rx="27" ry="22" fill="#F2542D" />
          <circle cx="-8" cy="-4" r="6.8" fill="#FFFFFF" />
          <circle cx="9" cy="-4" r="6.8" fill="#FFFFFF" />
          <circle data-pupil="" data-bx="-8" data-by="-4" cx="-8" cy="-4" r="3.4" fill="#141218" />
          <circle data-pupil="" data-bx="9" data-by="-4" cx="9" cy="-4" r="3.4" fill="#141218" />
          {renderMouthAndBrows(mood, false)}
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
          {renderMouthAndBrows(mood, true)}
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
          {renderMouthAndBrows(mood, false)}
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
