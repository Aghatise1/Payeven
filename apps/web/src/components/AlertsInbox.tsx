"use client";

import { useState } from "react";
import {
  ArrowSquareOut,
  CaretDown,
  CheckCircle,
  ShieldCheck,
  XCircle,
} from "@phosphor-icons/react";
import {
  formatNgn,
  stellarExplorerTxUrl,
  type AgentProposal,
  type AutonomyMode,
  type VirtualSubCard,
} from "@payfair/shared";
import { AiGlowPillButton } from "./AiGlowPillButton";
import { OgletFace } from "./OgletAgentCrew";
import { OgletMiniBuddy } from "./OgletMiniBuddy";

interface AlertsInboxProps {
  proposals: AgentProposal[];
  cards: VirtualSubCard[];
  autonomyMode: AutonomyMode;
  busy: boolean;
  onScan: () => Promise<void>;
  onApprove: (proposal: AgentProposal) => void;
  onReject: (proposalId: string) => Promise<void>;
}

export function AlertsInbox({
  proposals,
  cards,
  autonomyMode,
  busy,
  onScan,
  onApprove,
  onReject,
}: AlertsInboxProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const pending = proposals.filter((p) => p.status === "PENDING_APPROVAL");
  const history = proposals.filter((p) => p.status !== "PENDING_APPROVAL");
  const cardsById = new Map(cards.map((c) => [c.id, c]));

  const projectedSavings = pending.reduce(
    (sum, p) => sum + p.projectedAnnualYieldNgn,
    0
  );

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-[var(--pe-ink)]">
            Approval Queue
          </h2>
        </div>

        <AiGlowPillButton
          label={busy ? "Scanning..." : "Scan with AI"}
          disabled={busy}
          onClick={() => void onScan()}
        />
      </div>

      {/* Agentix-style 4-Tile Status Strip (White Pending + Emerald Resolved + Smoked Glass) */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="pe-focal-white rounded-[20px] p-4">
          <p className="text-xs font-medium opacity-70">Pending</p>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums">
            {pending.length}
          </p>
        </div>

        <div className="pe-focal-emerald rounded-[20px] p-4">
          <p className="text-xs font-semibold opacity-80">Resolved</p>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums">
            {history.length}
          </p>
        </div>

        <div className="pe-glass-panel rounded-[20px] p-4">
          <p className="text-xs text-[var(--pe-muted)]">Queued annual yield</p>
          <p className="mt-2 font-mono text-xl font-semibold text-[var(--pe-accent)] tabular-nums">
            +{formatNgn(projectedSavings)}
          </p>
        </div>

        <div className="pe-glass-panel rounded-[20px] p-4">
          <p className="text-xs text-[var(--pe-muted)]">Mode</p>
          <p className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--pe-ink)]">
            <ShieldCheck size={15} weight="fill" className="text-[var(--pe-accent)]" />
            <span>{autonomyMode === "TURBO" ? "Signed Turbo" : "Ask-First"}</span>
          </p>
        </div>
      </div>

      {/* Pending Queue — flattened single-level smoked glass cards */}
      {pending.length === 0 ? (
        <div className="pe-glass-panel flex flex-col items-center rounded-[20px] px-6 py-12 text-center">
          <OgletMiniBuddy className="text-[var(--pe-ink)]" />
          <p className="mt-3 text-sm font-semibold text-[var(--pe-ink)]">
            All clear
          </p>
          <p className="mt-1 max-w-sm text-xs leading-relaxed text-[var(--pe-muted)]">
            Bob found no idle plans or expiring trials waiting for review. Run a scan anytime to check your cards and upcoming renewals.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onScan()}
            className="pe-press mt-5 inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl bg-[var(--pe-accent)] px-4 py-2.5 text-xs font-semibold text-[var(--pe-accent-ink)] hover:opacity-90 disabled:opacity-50"
          >
            <span>{busy ? "Scanning..." : "Scan with AI"}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {pending.map((prop) => {
            const linkedCard = prop.cardId
              ? cardsById.get(prop.cardId)
              : undefined;
            const isTrialAlert = Boolean(
              prop.isFreeTrialAlert || linkedCard?.isFreeTrial
            );
            const cheaperAlt =
              prop.cheaperAlternative ?? linkedCard?.cheaperAlternative ?? null;
            const expanded = expandedId === prop.id;
            const detailsId = `approval-details-${prop.id}`;

            return (
              <div
                key={prop.id}
                className="pe-glass-panel rounded-2xl p-4 sm:px-5"
              >
                <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <OgletFace
                      agent={isTrialAlert ? "cookie" : "wobble"}
                      size={30}
                      className="shrink-0"
                    />
                    <div className="min-w-0 flex-1 break-words">
                      <h3 className="text-sm font-semibold leading-snug text-[var(--pe-ink)] sm:text-base">
                        {prop.title}
                      </h3>
                      {prop.actionType === "RUN_TASK" && <p className="mt-1 whitespace-pre-line text-sm text-[var(--pe-muted)]">{prop.reasoning.split("\n").slice(0,2).join("\n")}</p>}
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onApprove(prop)}
                      className="pe-press inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl bg-[var(--pe-accent)] px-4 py-2 text-xs font-semibold text-[var(--pe-accent-ink)] hover:opacity-90 disabled:opacity-50"
                    >
                      <CheckCircle size={14} weight="bold" />
                      <span>Approve</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onReject(prop.id)}
                      className="pe-press inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border border-[var(--pe-border-strong)] px-3.5 py-2 text-xs font-medium text-[var(--pe-ink)] hover:bg-[var(--pe-subtle)] disabled:opacity-50"
                    >
                      <XCircle size={14} />
                      <span>Dismiss</span>
                    </button>
                    <button
                      type="button"
                      aria-expanded={expanded}
                      aria-controls={detailsId}
                      onClick={() => setExpandedId(expanded ? null : prop.id)}
                      className="pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium text-[var(--pe-muted)] hover:bg-[var(--pe-subtle)] hover:text-[var(--pe-ink)]"
                    >
                      {expanded ? "Less info" : "More info"}
                      <CaretDown size={12} className={expanded ? "rotate-180" : undefined} />
                    </button>
                  </div>
                </div>

                <div id={detailsId} hidden={!expanded} className="mt-4 space-y-3 border-t border-[var(--pe-border)] pt-4 text-sm leading-relaxed text-[var(--pe-muted)]">
                  <p className="whitespace-pre-line">{prop.reasoning}</p>
                  {prop.projectedAnnualYieldNgn > 0 && (
                    <p>Projected annual yield: {formatNgn(prop.projectedAnnualYieldNgn)}</p>
                  )}
                  {cheaperAlt && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-[var(--pe-muted)]">
                        Cheaper alternative:{" "}
                        <strong className="font-medium text-[var(--pe-ink)]">
                          {cheaperAlt.name} (
                          {cheaperAlt.monthlyPriceNgn === 0
                            ? "Free"
                            : `${formatNgn(cheaperAlt.monthlyPriceNgn)}/mo`}
                          )
                        </strong>
                      </span>
                      <span className="font-mono font-semibold text-[var(--pe-accent)] tabular-nums">
                        Save {formatNgn(cheaperAlt.annualSavingsNgn)}/yr vs current plan
                      </span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Resolved Alert History */}
      {history.length > 0 && (
        <section className="pe-glass-panel overflow-hidden rounded-[20px]">
          <div className="border-b border-[var(--pe-border)] px-5 py-3.5">
            <h3 className="text-xs font-semibold text-[var(--pe-ink)]">
              Resolved History
            </h3>
          </div>
          <div className="divide-y divide-[var(--pe-border)]">
            {history.map((item) => {
              const txUrl = stellarExplorerTxUrl(item.stellarTxHash);
              return (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-xs"
                >
                  <div className="min-w-0 flex-1 break-words">
                    <p className="font-medium text-[var(--pe-ink)]">{item.title}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    {item.amountNgn > 0 && (
                      <span className="font-mono font-medium text-[var(--pe-ink)] tabular-nums">
                        {formatNgn(item.amountNgn)}
                      </span>
                    )}
                    {txUrl && (
                      <a
                        href={txUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-[var(--pe-accent)] hover:underline"
                      >
                        <span>Stellar</span>
                        <ArrowSquareOut size={12} />
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
