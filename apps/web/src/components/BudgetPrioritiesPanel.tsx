"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Info, WarningCircle } from "@phosphor-icons/react";
import {
  formatNgn,
  type AgentTask,
  type AutopilotState,
  type DashboardSnapshot,
  type EmergencyModePreview,
  type VaultAccount,
  type VirtualSubCard,
  type WeeklyReportSettings,
} from "@payfair/shared";
import { payfairApi } from "@/lib/api";

interface BudgetPrioritiesPanelProps {
  vault: VaultAccount;
  cards: VirtualSubCard[];
  tasks: AgentTask[];
  stellarNetwork: string;
  autopilot?: AutopilotState;
  weeklyReport?: WeeklyReportSettings;
  onSnapshotUpdated?: (snapshot: DashboardSnapshot) => void;
  onNotify?: (msg: string) => void;
}

const REPORT_TIMEZONES = [
  "Africa/Lagos",
  "UTC",
  "Europe/London",
  "America/New_York",
  "America/Los_Angeles",
  "Asia/Dubai",
];

const WEEKDAYS = [
  { value: 1, label: "Monday" },
  { value: 2, label: "Tuesday" },
  { value: 3, label: "Wednesday" },
  { value: 4, label: "Thursday" },
  { value: 5, label: "Friday" },
  { value: 6, label: "Saturday" },
  { value: 7, label: "Sunday" },
];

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
  autopilot,
  weeklyReport,
  onSnapshotUpdated,
  onNotify,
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

  // Persisted Financial Autopilot state
  const activeScheduledTasks = useMemo(
    () => tasks.filter((t) => t.status === "ACTIVE" && t.schedule !== "MANUAL"),
    [tasks]
  );
  const [reserveDraft, setReserveDraft] = useState(String(autopilot?.reserveNgn ?? 0));
  const [allocDrafts, setAllocDrafts] = useState<Record<string, string>>({});
  const [authTaskId, setAuthTaskId] = useState<string | null>(null);
  const [authCapDraft, setAuthCapDraft] = useState("");
  const [authExpiryDays, setAuthExpiryDays] = useState("90");
  const [autoBusy, setAutoBusy] = useState(false);
  const [autoMsg, setAutoMsg] = useState<string | null>(null);

  // Emergency Mode state
  const [emergencyPreview, setEmergencyPreview] = useState<EmergencyModePreview | null>(null);
  const [selectedPauseIds, setSelectedPauseIds] = useState<string[]>([]);
  const [emergencyConfirmed, setEmergencyConfirmed] = useState(false);
  const [emergencyBusy, setEmergencyBusy] = useState(false);

  // Weekly Bob Report state
  const [reportEnabled, setReportEnabled] = useState(Boolean(weeklyReport?.enabled));
  const [reportTz, setReportTz] = useState(weeklyReport?.timezone || "Africa/Lagos");
  const [reportDay, setReportDay] = useState(weeklyReport?.dayOfWeek ?? 1);
  const [reportHour, setReportHour] = useState(weeklyReport?.hourLocal ?? 8);
  const [reportBusy, setReportBusy] = useState(false);
  const [privateReport, setPrivateReport] = useState<{ weekKey: string; text: string; sentAt: string | null } | null>(null);

  useEffect(() => {
    setReserveDraft(String(autopilot?.reserveNgn ?? 0));
    const next: Record<string, string> = {};
    for (const row of autopilot?.allocations ?? []) {
      next[row.taskId] = String(row.allocatedNgn);
    }
    setAllocDrafts(next);
  }, [autopilot]);

  useEffect(() => {
    if (!weeklyReport) return;
    setReportEnabled(weeklyReport.enabled);
    setReportTz(weeklyReport.timezone);
    setReportDay(weeklyReport.dayOfWeek);
    setReportHour(weeklyReport.hourLocal);
  }, [weeklyReport]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const week = new URLSearchParams(window.location.search).get("weeklyReport");
    if (!week) return;
    void payfairApi
      .getWeeklyPrivateReport(vault.id, week)
      .then((res) => setPrivateReport(res))
      .catch(() => {});
  }, [vault.id]);

  async function handleSaveAllocations(e: React.FormEvent) {
    e.preventDefault();
    setAutoBusy(true);
    setAutoMsg(null);
    try {
      const allocations = activeScheduledTasks.map((t) => ({
        taskId: t.id,
        amountNgn: Math.max(0, Number(allocDrafts[t.id] || 0)),
      }));
      const res = await payfairApi.persistAutopilotAllocations(vault.id, {
        reserveNgn: Math.max(0, Number(reserveDraft || 0)),
        allocations,
      });
      onSnapshotUpdated?.(res.snapshot);
      const msg = `Saved simulated Autopilot allocations (${formatNgn(res.autopilot.allocatedTotalNgn)} allocated, ${formatNgn(res.autopilot.reserveNgn)} protected reserve).`;
      setAutoMsg(msg);
      onNotify?.(msg);
    } catch (err) {
      setAutoMsg(err instanceof Error ? err.message : "Could not save allocations.");
    } finally {
      setAutoBusy(false);
    }
  }

  async function handleAuthoriseBill(task: AgentTask) {
    setAutoBusy(true);
    setAutoMsg(null);
    try {
      const cap = Number(authCapDraft || task.totalAmountNgn);
      const days = Math.max(1, Math.min(365, Number(authExpiryDays || 90)));
      const expiresAt = new Date(Date.now() + days * 86_400_000).toISOString();
      const res = await payfairApi.authoriseAutopilotTask(vault.id, task.id, {
        maxAmountNgn: cap,
        expiresAt,
      });
      onSnapshotUpdated?.(res.snapshot);
      setAuthTaskId(null);
      const msg = `Authorised "${task.title}" up to ${formatNgn(cap)} (revocable anytime).`;
      setAutoMsg(msg);
      onNotify?.(msg);
    } catch (err) {
      setAutoMsg(err instanceof Error ? err.message : "Could not authorise bill.");
    } finally {
      setAutoBusy(false);
    }
  }

  async function handleRevokeAuth(task: AgentTask) {
    setAutoBusy(true);
    setAutoMsg(null);
    try {
      const res = await payfairApi.revokeAutopilotTask(vault.id, task.id);
      onSnapshotUpdated?.(res.snapshot);
      const msg = `Revoked Autopilot authorisation for "${task.title}".`;
      setAutoMsg(msg);
      onNotify?.(msg);
    } catch (err) {
      setAutoMsg(err instanceof Error ? err.message : "Could not revoke authorisation.");
    } finally {
      setAutoBusy(false);
    }
  }

  async function handleRunDueBills() {
    setAutoBusy(true);
    setAutoMsg(null);
    try {
      const res = await payfairApi.runDueAutopilotBills(vault.id);
      onSnapshotUpdated?.(res.snapshot);
      const executed = res.outcomes.filter((o) => o.status === "EXECUTED").length;
      const queued = res.outcomes.filter((o) => o.status === "QUEUED_ASK_FIRST").length;
      const msg = executed
        ? `Executed ${executed} authorised due bill${executed === 1 ? "" : "s"} (simulated).`
        : queued
          ? `Ask First is active: queued ${queued} bill${queued === 1 ? "" : "s"} for your approval.`
          : "No authorised due bills executed (check Ask First, authorisation, or funds).";
      setAutoMsg(msg);
      onNotify?.(msg);
    } catch (err) {
      setAutoMsg(err instanceof Error ? err.message : "Could not run due bills.");
    } finally {
      setAutoBusy(false);
    }
  }

  async function handleLoadEmergencyPreview() {
    setEmergencyBusy(true);
    try {
      const preview = await payfairApi.previewEmergencyMode(vault.id);
      setEmergencyPreview(preview);
      setSelectedPauseIds(preview.eligibleBills.map((b) => b.taskId));
      setEmergencyConfirmed(false);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : "Could not load Emergency Mode preview.");
    } finally {
      setEmergencyBusy(false);
    }
  }

  async function handlePauseEmergency() {
    if (!selectedPauseIds.length || !emergencyConfirmed) return;
    setEmergencyBusy(true);
    try {
      const res = await payfairApi.pauseEmergencyBills(vault.id, selectedPauseIds);
      onSnapshotUpdated?.(res.snapshot);
      setEmergencyPreview(await payfairApi.previewEmergencyMode(vault.id));
      setEmergencyConfirmed(false);
      onNotify?.(
        `Paused ${res.pausedIds.length} PayEven schedule${res.pausedIds.length === 1 ? "" : "s"} and released ${formatNgn(res.releasedNgn)}.`
      );
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : "Could not pause selected schedules.");
    } finally {
      setEmergencyBusy(false);
    }
  }

  async function handleResumeEmergency(taskId: string) {
    setEmergencyBusy(true);
    try {
      const res = await payfairApi.resumeEmergencyBills(vault.id, [taskId]);
      onSnapshotUpdated?.(res.snapshot);
      setEmergencyPreview(await payfairApi.previewEmergencyMode(vault.id));
      onNotify?.("Schedule resumed for the next billing cycle (no catch-up charge).");
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : "Could not resume schedule.");
    } finally {
      setEmergencyBusy(false);
    }
  }

  async function handleSaveWeeklyReport(e: React.FormEvent) {
    e.preventDefault();
    setReportBusy(true);
    try {
      const res = await payfairApi.updateWeeklyReportSettings(vault.id, {
        enabled: reportEnabled,
        timezone: reportTz,
        dayOfWeek: reportDay,
        hourLocal: reportHour,
      });
      onSnapshotUpdated?.(res.snapshot);
      onNotify?.(
        res.settings.enabled
          ? `Weekly Bob Report emails enabled (${res.settings.timezone}).`
          : "Weekly Bob Report emails turned off."
      );
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : "Could not update weekly report settings.");
    } finally {
      setReportBusy(false);
    }
  }

  async function handleViewPrivateReport() {
    setReportBusy(true);
    try {
      const res = await payfairApi.getWeeklyPrivateReport(vault.id);
      setPrivateReport(res);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : "Could not load weekly report.");
    } finally {
      setReportBusy(false);
    }
  }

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
      {/* Minimal 4-Card Fund Strip (Actual Persisted Simulated Balances) */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="pe-glass-panel rounded-2xl p-4">
          <p className="text-[11px] text-[var(--pe-muted)]">Available</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-[var(--pe-ink)] tabular-nums">
            {formatNgn(availableMain)}
          </p>
        </div>

        <div className="pe-glass-panel rounded-2xl p-4">
          <p className="text-[11px] text-[var(--pe-muted)]">Autopilot Allocated</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-[var(--pe-ink)] tabular-nums">
            {formatNgn(autopilot?.allocatedTotalNgn ?? 0)}
          </p>
          <p className="mt-0.5 text-[10px] text-[var(--pe-muted)]">
            Scheduled: {formatNgn(reservedBills)}
          </p>
        </div>

        <div className="pe-glass-panel rounded-2xl p-4">
          <p className="text-[11px] text-[var(--pe-muted)]">Protected Reserve</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-[var(--pe-ink)] tabular-nums">
            {formatNgn(autopilot?.reserveNgn ?? 0)}
          </p>
          <p className="mt-0.5 text-[10px] text-[var(--pe-muted)]">
            Cards: {formatNgn(cardAllocations)}
          </p>
        </div>

        <div className="pe-focal-emerald rounded-2xl p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-semibold opacity-80">
              Yield
            </p>
            <button
              type="button"
              onClick={() => setInfoOpen((v) => !v)}
              aria-label="Yield & budget info"
              aria-expanded={infoOpen}
              className="pe-press -my-2 -mr-2 inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-current/25 opacity-85 hover:opacity-100"
            >
              <Info size={16} weight="bold" />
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
          <p>When Bob spots unused subscription funds, they can be moved to simulated yield after approval. The Testnet rate is {vault.yieldApy}% APY.</p>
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
      {/* Financial Autopilot: Persisted Simulated Allocations & Per-Bill Authorisation */}
      <section className="pe-glass-panel rounded-2xl p-5 space-y-4" aria-label="Financial Autopilot">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--pe-border)] pb-3">
          <div>
            <h3 className="text-sm font-semibold text-[var(--pe-ink)]">Financial Autopilot</h3>
            <p className="mt-0.5 text-xs text-[var(--pe-muted)]">
              Persist simulated bill allocations, protect a reserve, and explicitly authorise due bills ({vault.autonomyMode === "TURBO" ? "Turbo active" : "Ask First active"}).
            </p>
          </div>
          <button
            type="button"
            disabled={autoBusy || activeScheduledTasks.length === 0}
            onClick={() => void handleRunDueBills()}
            className="pe-press min-h-11 cursor-pointer rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3.5 text-xs font-semibold text-[var(--pe-ink)] disabled:opacity-50"
          >
            Run due bills
          </button>
        </div>

        <form onSubmit={handleSaveAllocations} className="space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-xs">
              <span className="font-medium text-[var(--pe-ink)]">Protected reserve (₦)</span>
              <input
                type="number"
                min={0}
                step={100}
                value={reserveDraft}
                onChange={(e) => setReserveDraft(e.target.value)}
                className="min-h-11 w-44 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 font-mono text-xs tabular-nums"
              />
            </label>
            <button
              type="submit"
              disabled={autoBusy}
              className="pe-press min-h-11 cursor-pointer rounded-xl bg-[var(--pe-invert-bg)] px-4 text-xs font-semibold text-[var(--pe-invert-ink)] disabled:opacity-50"
            >
              {autoBusy ? "Saving..." : "Save allocations"}
            </button>
          </div>

          {activeScheduledTasks.length === 0 ? (
            <p className="text-xs text-[var(--pe-muted)]">
              Add a scheduled bill in Bills &amp; Payouts to persist allocations or grant Autopilot authorisation.
            </p>
          ) : (
            <div className="divide-y divide-[var(--pe-border)]">
              {activeScheduledTasks.map((task) => {
                const auth = autopilot?.authorisations.find((a) => a.taskId === task.id);
                const isEditingAuth = authTaskId === task.id;
                return (
                  <div key={task.id} className="py-3 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-[var(--pe-ink)]">{task.title}</p>
                        <p className="text-[11px] text-[var(--pe-muted)]">
                          Due {formatNgn(task.totalAmountNgn)} · {task.schedule}
                          {auth ? ` · Auth: ${auth.status} (cap ${formatNgn(auth.maxAmountNgn)})` : " · Not authorised"}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="flex items-center gap-1.5">
                          <span className="text-[11px] text-[var(--pe-muted)]">Alloc (₦)</span>
                          <input
                            type="number"
                            min={0}
                            step={100}
                            aria-label={`Allocation for ${task.title}`}
                            value={allocDrafts[task.id] ?? "0"}
                            onChange={(e) =>
                              setAllocDrafts((prev) => ({ ...prev, [task.id]: e.target.value }))
                            }
                            className="min-h-11 w-28 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-2.5 font-mono text-xs tabular-nums"
                          />
                        </label>
                        {auth?.status === "ACTIVE" ? (
                          <button
                            type="button"
                            disabled={autoBusy}
                            onClick={() => void handleRevokeAuth(task)}
                            className="pe-press min-h-11 cursor-pointer rounded-xl border border-red-500/40 bg-red-500/10 px-3 text-xs font-semibold text-red-600 dark:text-red-400"
                          >
                            Revoke
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={autoBusy}
                            onClick={() => {
                              setAuthTaskId(isEditingAuth ? null : task.id);
                              setAuthCapDraft(String(task.totalAmountNgn));
                            }}
                            className="pe-press min-h-11 cursor-pointer rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 text-xs font-semibold text-[var(--pe-ink)]"
                          >
                            {auth?.status === "NEEDS_REAPPROVAL" ? "Re-approve" : "Authorise"}
                          </button>
                        )}
                      </div>
                    </div>

                    {isEditingAuth && (
                      <div className="flex flex-wrap items-end gap-2 rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-3">
                        <label className="flex flex-col gap-1">
                          <span className="text-[11px] text-[var(--pe-muted)]">Max cap (₦)</span>
                          <input
                            type="number"
                            min={task.totalAmountNgn}
                            value={authCapDraft}
                            onChange={(e) => setAuthCapDraft(e.target.value)}
                            className="min-h-11 w-32 rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-card-solid)] px-2.5 font-mono text-xs"
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="text-[11px] text-[var(--pe-muted)]">Valid (days)</span>
                          <input
                            type="number"
                            min={1}
                            max={365}
                            value={authExpiryDays}
                            onChange={(e) => setAuthExpiryDays(e.target.value)}
                            className="min-h-11 w-24 rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-card-solid)] px-2.5 font-mono text-xs"
                          />
                        </label>
                        <button
                          type="button"
                          disabled={autoBusy}
                          onClick={() => void handleAuthoriseBill(task)}
                          className="pe-press min-h-11 cursor-pointer rounded-lg bg-[var(--pe-accent)] px-3.5 text-xs font-semibold text-[var(--pe-accent-ink)]"
                        >
                          Confirm authorisation
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </form>

        {autoMsg && (
          <p role="status" className="rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] px-3 py-2 text-xs text-[var(--pe-ink)]">
            {autoMsg}
          </p>
        )}
      </section>

      {/* Emergency Mode: Preview, Pause Selected Schedules & Resume */}
      <section className="pe-glass-panel rounded-2xl p-5 space-y-3" aria-label="Emergency Mode">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[var(--pe-ink)]">Emergency Mode</h3>
            <p className="mt-0.5 text-xs text-[var(--pe-muted)]">
              Preview non-essential PayEven schedules you can pause to free simulated allocations while protecting essentials.
            </p>
          </div>
          <button
            type="button"
            disabled={emergencyBusy}
            onClick={() => void handleLoadEmergencyPreview()}
            className="pe-press min-h-11 cursor-pointer rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3.5 text-xs font-semibold text-[var(--pe-ink)] disabled:opacity-50"
          >
            {emergencyBusy ? "Checking..." : emergencyPreview ? "Refresh preview" : "Preview Emergency Mode"}
          </button>
        </div>

        {emergencyPreview && (
          <div className="space-y-3 border-t border-[var(--pe-border)] pt-3 text-xs">
            <p className="rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] px-3 py-2 text-[var(--pe-muted)]">
              {emergencyPreview.disclaimer}
            </p>

            {emergencyPreview.protectedBills.length > 0 && (
              <div>
                <p className="font-semibold text-[var(--pe-ink)]">
                  Protected essentials ({emergencyPreview.protectedBills.length})
                </p>
                <p className="text-[var(--pe-muted)]">
                  {emergencyPreview.protectedBills.map((b) => `${b.title} (${formatNgn(b.amountNgn)})`).join(" · ")}
                </p>
              </div>
            )}

            {emergencyPreview.eligibleBills.length > 0 ? (
              <div className="space-y-2">
                <p className="font-semibold text-[var(--pe-ink)]">
                  Eligible PayEven schedules · Up to {formatNgn(emergencyPreview.totalReleasableNgn)} in simulated allocations can be freed
                </p>
                {emergencyPreview.eligibleBills.map((bill) => {
                  const checked = selectedPauseIds.includes(bill.taskId);
                  return (
                    <label key={bill.taskId} className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] px-3 py-2.5">
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setSelectedPauseIds((prev) =>
                              e.target.checked
                                ? [...prev, bill.taskId]
                                : prev.filter((id) => id !== bill.taskId)
                            )
                          }
                          className="h-4 w-4"
                        />
                        <span className="font-medium text-[var(--pe-ink)]">{bill.title}</span>
                      </span>
                      <span className="font-mono text-[var(--pe-muted)]">
                        Alloc {formatNgn(bill.allocatedNgn)} · Bill {formatNgn(bill.amountNgn)}
                      </span>
                    </label>
                  );
                })}
                <label className="flex cursor-pointer items-start gap-2 pt-1 text-[var(--pe-muted)]">
                  <input
                    type="checkbox"
                    checked={emergencyConfirmed}
                    onChange={(e) => setEmergencyConfirmed(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0"
                  />
                  <span>
                    I understand this pauses only selected PayEven schedules and does not cancel external merchant subscriptions.
                  </span>
                </label>
                <button
                  type="button"
                  disabled={emergencyBusy || !selectedPauseIds.length || !emergencyConfirmed}
                  onClick={() => void handlePauseEmergency()}
                  className="pe-press min-h-11 cursor-pointer rounded-xl bg-[var(--pe-invert-bg)] px-4 text-xs font-semibold text-[var(--pe-invert-ink)] disabled:opacity-40"
                >
                  Pause selected schedules
                </button>
              </div>
            ) : (
              <p className="text-[var(--pe-muted)]">No non-essential active schedules to pause.</p>
            )}

            {emergencyPreview.pausedBills.length > 0 && (
              <div className="space-y-2 border-t border-[var(--pe-border)] pt-3">
                <p className="font-semibold text-[var(--pe-ink)]">Paused PayEven schedules</p>
                {emergencyPreview.pausedBills.map((bill) => (
                  <div key={bill.taskId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] px-3 py-2">
                    <div>
                      <p className="font-medium text-[var(--pe-ink)]">{bill.title}</p>
                      <p className="text-[11px] text-[var(--pe-muted)]">
                        Released {formatNgn(bill.releasedNgn)} · Resuming skips missed cycles
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={emergencyBusy}
                      onClick={() => void handleResumeEmergency(bill.taskId)}
                      className="pe-press min-h-11 cursor-pointer rounded-xl border border-[var(--pe-border-strong)] px-3 text-xs font-semibold text-[var(--pe-ink)]"
                    >
                      Resume
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Weekly Bob Report: Opt-in Email Delivery & Private Report */}
      <section className="pe-glass-panel rounded-2xl p-5 space-y-3" aria-label="Weekly Bob Report">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[var(--pe-ink)]">Weekly Bob Report</h3>
            <p className="mt-0.5 text-xs text-[var(--pe-muted)]">
              Opt-in weekly email digest with an authenticated link to your private report and one-click unsubscribe.
            </p>
          </div>
          <button
            type="button"
            disabled={reportBusy}
            onClick={() => void handleViewPrivateReport()}
            className="pe-press min-h-11 cursor-pointer rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3.5 text-xs font-semibold text-[var(--pe-ink)]"
          >
            View private report
          </button>
        </div>

        <form onSubmit={handleSaveWeeklyReport} className="space-y-3 border-t border-[var(--pe-border)] pt-3 text-xs">
          <label className="flex cursor-pointer items-center gap-2.5">
            <input
              type="checkbox"
              checked={reportEnabled}
              disabled={!weeklyReport?.emailVerified && !reportEnabled}
              onChange={(e) => setReportEnabled(e.target.checked)}
              className="h-4 w-4"
            />
            <span className="font-medium text-[var(--pe-ink)]">
              Send weekly Bob report emails
            </span>
            {!weeklyReport?.emailVerified && (
              <span className="text-[11px] text-[var(--pe-muted)]">
                (Requires a verified email address)
              </span>
            )}
          </label>

          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-[var(--pe-muted)]">Time zone</span>
              <select
                value={reportTz}
                onChange={(e) => setReportTz(e.target.value)}
                className="min-h-11 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 text-xs"
              >
                {REPORT_TIMEZONES.map((tz) => (
                  <option key={tz} value={tz}>{tz}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-[var(--pe-muted)]">Day</span>
              <select
                value={reportDay}
                onChange={(e) => setReportDay(Number(e.target.value))}
                className="min-h-11 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 text-xs"
              >
                {WEEKDAYS.map((d) => (
                  <option key={d.value} value={d.value}>{d.label}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-[var(--pe-muted)]">Hour (local)</span>
              <select
                value={reportHour}
                onChange={(e) => setReportHour(Number(e.target.value))}
                className="min-h-11 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 text-xs"
              >
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>
                ))}
              </select>
            </label>
            <button
              type="submit"
              disabled={reportBusy}
              className="pe-press min-h-11 cursor-pointer rounded-xl bg-[var(--pe-invert-bg)] px-4 text-xs font-semibold text-[var(--pe-invert-ink)] disabled:opacity-50"
            >
              {reportBusy ? "Saving..." : "Save preferences"}
            </button>
          </div>
        </form>

        {privateReport && (
          <div className="rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-3.5 text-xs">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <strong className="text-[var(--pe-ink)]">Private Report · {privateReport.weekKey}</strong>
              <button
                type="button"
                onClick={() => setPrivateReport(null)}
                className="min-h-11 px-2 text-xs underline"
              >
                Hide
              </button>
            </div>
            <pre className="whitespace-pre-wrap font-sans leading-relaxed text-[var(--pe-ink)]">
              {privateReport.text}
            </pre>
          </div>
        )}
      </section>
    </div>
  );
}
