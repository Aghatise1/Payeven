"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Info, WarningCircle } from "@phosphor-icons/react";
import {
  formatNgn,
  type AgentTask,
  type VaultAccount,
  type VirtualSubCard,
} from "@payfair/shared";

interface BudgetPrioritiesPanelProps {
  vault: VaultAccount;
  cards: VirtualSubCard[];
  tasks: AgentTask[];
  stellarNetwork: string;
}

interface BudgetCategoryRow {
  id: string;
  label: string;
  source: string;
  monthlyNeedNgn: number;
  allocatedNgn: number;
}

export function BudgetPrioritiesPanel({
  vault,
  cards,
  tasks,
  stellarNetwork,
}: BudgetPrioritiesPanelProps) {
  const baseCategories = useMemo<BudgetCategoryRow[]>(() => {
    const map = new Map<string, BudgetCategoryRow>();

    for (const task of tasks) {
      const key = `bill:${task.tag}`;
      const existing = map.get(key);
      if (existing) {
        existing.monthlyNeedNgn += task.totalAmountNgn;
        existing.source = `${existing.source}, ${task.title}`;
      } else {
        map.set(key, {
          id: key,
          label: task.tag === "Bills" ? "Rent & Utilities" : task.tag,
          source: task.title,
          monthlyNeedNgn: task.totalAmountNgn,
          allocatedNgn: 0,
        });
      }
    }

    for (const card of cards) {
      if (card.status === "FROZEN") continue;
      const key = `card:${card.tag}`;
      const existing = map.get(key);
      if (existing) {
        existing.monthlyNeedNgn += card.monthlyBudgetNgn;
        existing.allocatedNgn += card.allocatedBalanceNgn;
        existing.source = `${existing.source}, ${card.label}`;
      } else {
        map.set(key, {
          id: key,
          label: card.tag,
          source: card.allowedMerchants?.join(", ") || card.linkedService,
          monthlyNeedNgn: card.monthlyBudgetNgn,
          allocatedNgn: card.allocatedBalanceNgn,
        });
      }
    }

    return Array.from(map.values());
  }, [cards, tasks]);

  const [order, setOrder] = useState<string[]>([]);
  const [infoOpen, setInfoOpen] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("payeven_budget_priority_order");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setOrder(parsed.map(String));
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const orderedCategories = useMemo(() => {
    const ids = baseCategories.map((c) => c.id);
    const mergedOrder = [
      ...order.filter((id) => ids.includes(id)),
      ...ids.filter((id) => !order.includes(id)),
    ];
    const byId = new Map(baseCategories.map((c) => [c.id, c]));
    return mergedOrder
      .map((id) => byId.get(id))
      .filter((c): c is BudgetCategoryRow => Boolean(c));
  }, [baseCategories, order]);

  function moveCategory(index: number, delta: -1 | 1) {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= orderedCategories.length) return;
    const nextOrder = orderedCategories.map((c) => c.id);
    const [moved] = nextOrder.splice(index, 1);
    nextOrder.splice(nextIdx, 0, moved);
    setOrder(nextOrder);
    try {
      window.localStorage.setItem(
        "payeven_budget_priority_order",
        JSON.stringify(nextOrder)
      );
    } catch {
      // Ignore
    }
  }

  const reservedBills = tasks.reduce((s, t) => s + t.totalAmountNgn, 0);
  const cardAllocations = cards.reduce((s, c) => s + c.allocatedBalanceNgn, 0);
  const availableMain = vault.mainBalanceNgn;
  const totalCommitments = orderedCategories.reduce(
    (s, c) => s + c.monthlyNeedNgn,
    0
  );
  const coverablePool = availableMain + cardAllocations;

  // Walk user-ranked priorities to calculate exactly what is covered vs deferred
  const coverageRows = useMemo(() => {
    let remaining = coverablePool;
    return orderedCategories.map((cat) => {
      const covered = Math.min(remaining, cat.monthlyNeedNgn);
      remaining = Math.max(0, remaining - covered);
      const shortfall = Math.max(0, cat.monthlyNeedNgn - covered);
      return {
        ...cat,
        covered,
        shortfall,
        status:
          shortfall === 0
            ? ("covered" as const)
            : covered > 0
              ? ("partial" as const)
              : ("deferred" as const),
      };
    });
  }, [orderedCategories, coverablePool]);

  const totalShortfall = Math.max(0, totalCommitments - coverablePool);

  return (
    <div className="space-y-4">
      {/* Minimal 4-Card Fund Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="pe-glass-panel rounded-2xl p-4">
          <p className="text-[11px] text-[var(--pe-muted)]">Available</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-[var(--pe-ink)] tabular-nums">
            {formatNgn(availableMain)}
          </p>
        </div>

        <div className="pe-glass-panel rounded-2xl p-4">
          <p className="text-[11px] text-[var(--pe-muted)]">Bills</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-[var(--pe-ink)] tabular-nums">
            {formatNgn(reservedBills)}
          </p>
        </div>

        <div className="pe-glass-panel rounded-2xl p-4">
          <p className="text-[11px] text-[var(--pe-muted)]">Cards</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-[var(--pe-ink)] tabular-nums">
            {formatNgn(cardAllocations)}
          </p>
        </div>

        <div className="pe-focal-emerald rounded-2xl p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-semibold opacity-80">
              Yield · {vault.yieldApy}%
            </p>
            <button
              type="button"
              onClick={() => setInfoOpen((v) => !v)}
              aria-label="Yield & budget info"
              aria-expanded={infoOpen}
              className="pe-press inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border border-current/25 opacity-80 hover:opacity-100"
            >
              <Info size={13} weight="bold" />
            </button>
          </div>
          <p className="mt-1.5 font-mono text-xl font-bold tabular-nums">
            {formatNgn(vault.yieldBalanceNgn)}
          </p>
        </div>
      </div>

      {/* Expandable (i) Info Drawer — Only shown when user taps (i) */}
      {infoOpen && (
        <div className="pe-glass-panel rounded-2xl p-4 text-xs text-[var(--pe-muted)]">
          <ul className="space-y-1.5">
            <li>• Multi-chain yield ({vault.yieldApy}% APY simulated) works across Stellar, Ethereum, Base, Polygon, Solana, TON &amp; Sui.</li>
            <li>• Idle wallet balances or unused card/subscription budgets can be swept into yield (+{formatNgn(vault.estimatedAnnualYieldNgn)}/yr projected).</li>
            <li>• Rank budget priorities below — Bob never moves funds without your approval.</li>
          </ul>
        </div>
      )}

      {/* Minimal Priority Ranking */}
      <section className="pe-glass-panel rounded-2xl p-5">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--pe-border)] pb-3">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-[var(--pe-ink)]">
              Budget Priorities
            </h3>
            <button
              type="button"
              onClick={() => setInfoOpen((v) => !v)}
              aria-label="Budget priorities info"
              className="pe-press inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border border-[var(--pe-border-strong)] text-[var(--pe-muted)] hover:text-[var(--pe-ink)]"
            >
              <Info size={12} weight="bold" />
            </button>
          </div>
          <span className="font-mono text-xs text-[var(--pe-muted)] tabular-nums">
            {formatNgn(totalCommitments)}
          </span>
        </div>

        {totalShortfall > 0 && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3.5 py-2.5 text-xs text-[var(--pe-ink)]">
            <WarningCircle size={15} className="mt-0.5 shrink-0" />
            <span>
              Shortfall of{" "}
              <strong className="font-mono">{formatNgn(totalShortfall)}</strong>{" "}
              detected against current commitments. Lower-priority categories below would be deferred until you top up or approve a reallocation.
            </span>
          </div>
        )}

        {coverageRows.length === 0 ? (
          <p className="py-6 text-center text-xs text-[var(--pe-muted)]">
            Add cards or bills to configure monthly budget priorities.
          </p>
        ) : (
          <div className="mt-3 divide-y divide-[var(--pe-border)]">
            {coverageRows.map((row, idx) => (
              <div
                key={row.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-[var(--pe-border-strong)] font-mono text-[11px] font-semibold text-[var(--pe-muted)]">
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[var(--pe-ink)]">
                      {row.label}
                    </p>
                    <p className="truncate text-[11px] text-[var(--pe-muted)]">
                      {row.source}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <p className="font-mono font-semibold text-[var(--pe-ink)] tabular-nums">
                      {formatNgn(row.monthlyNeedNgn)}
                    </p>
                    <p className="font-mono text-[10px] text-[var(--pe-muted)]">
                      {row.status === "covered"
                        ? "Covered"
                        : row.status === "partial"
                          ? `Partial (${formatNgn(row.shortfall)} short)`
                          : "Deferred on shortfall"}
                    </p>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveCategory(idx, -1)}
                      aria-label={`Move ${row.label} higher priority`}
                      className="pe-press flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-[var(--pe-border-strong)] text-[var(--pe-muted)] hover:text-[var(--pe-ink)] disabled:opacity-30"
                    >
                      <ArrowUp size={12} weight="bold" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === coverageRows.length - 1}
                      onClick={() => moveCategory(idx, 1)}
                      aria-label={`Move ${row.label} lower priority`}
                      className="pe-press flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-[var(--pe-border-strong)] text-[var(--pe-muted)] hover:text-[var(--pe-ink)] disabled:opacity-30"
                    >
                      <ArrowDown size={12} weight="bold" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
