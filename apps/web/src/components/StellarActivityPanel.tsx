"use client";

import { useCallback, useEffect, useState } from "react";
import type {
  DashboardSnapshot,
  PayoutAttemptRecord,
  ProjectInvoiceRecord,
  ProjectRecord,
} from "@payfair/shared";
import { payfairApi } from "@/lib/api";

export function StellarActivityPanel({ snapshot }: { snapshot: DashboardSnapshot }) {
  const vaultId = snapshot.vault.id;
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [attempts, setAttempts] = useState<PayoutAttemptRecord[]>([]);
  const [invoices, setInvoices] = useState<ProjectInvoiceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [pRes, aRes, iRes] = await Promise.all([
        payfairApi.listProjects(vaultId),
        payfairApi.listPayoutAttempts(vaultId),
        payfairApi.listProjectInvoices(vaultId),
      ]);
      setProjects(pRes.projects);
      setAttempts(aRes.attempts);
      setInvoices(iRes.invoices);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load Stellar activity.");
    } finally {
      setLoading(false);
    }
  }, [vaultId]);

  useEffect(() => {
    void load();
  }, [load]);

  const projectById = new Map(projects.map((p) => [p.id, p]));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-[var(--pe-ink)]">Activity</h2>
          <p className="mt-0.5 text-xs text-[var(--pe-muted)]">
            Persistent Stellar Testnet invoices, payout attempts, charged fees, remaining project budgets, and explorer receipts.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="min-h-11 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-card)] px-3.5 text-xs font-medium text-[var(--pe-ink)] hover:border-[var(--pe-accent)]"
        >
          Refresh activity
        </button>
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-600 dark:text-red-300">
          {error}
        </p>
      )}

      {loading ? (
        <p role="status" className="text-xs text-[var(--pe-muted)]">Loading activity…</p>
      ) : (
        <>
          <section className="rounded-2xl border border-[var(--pe-border)] bg-[var(--pe-card)] p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[var(--pe-ink)]">Outgoing Stellar Testnet payouts</h3>
            {attempts.length === 0 ? (
              <p className="text-xs text-[var(--pe-muted)]">No payout settlement attempts recorded yet.</p>
            ) : (
              <div className="space-y-2.5">
                {attempts.map((a) => {
                  const proj = projectById.get(a.projectId);
                  return (
                    <div
                      key={a.id}
                      className="rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-3.5 text-xs space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-semibold text-[var(--pe-ink)]">
                          {proj?.name ?? "Project"} · Draft v{a.draftVersion} ·{" "}
                          <span className="font-mono">{a.status}</span>
                        </p>
                        {a.explorerUrl && (
                          <a
                            href={a.explorerUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="font-mono text-xs text-[var(--pe-accent)] underline"
                          >
                            Stellar Expert receipt
                          </a>
                        )}
                      </div>
                      <p className="text-[11px] text-[var(--pe-muted)]">
                        Fee: {a.chargedFeeXlm ? `${a.chargedFeeXlm} XLM charged` : `up to ${a.maxFeeXlm} XLM max`} ·
                        Remaining project budget: {proj?.availableXlm ?? "—"} XLM · Memo{" "}
                        <span className="font-mono">{a.memoText}</span>
                      </p>
                      {a.verifiedOperations.length > 0 && (
                        <ul className="space-y-0.5 text-[11px] text-[var(--pe-muted)]">
                          {a.verifiedOperations.map((op) => (
                            <li key={op.operationId} className="font-mono">
                              Op {op.operationId}: {op.recipientName} ({op.to.slice(0, 6)}…{op.to.slice(-4)}) ← {op.amountXlm} XLM
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-[var(--pe-border)] bg-[var(--pe-card)] p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[var(--pe-ink)]">Client invoices</h3>
            {invoices.length === 0 ? (
              <p className="text-xs text-[var(--pe-muted)]">No client invoices created yet.</p>
            ) : (
              <div className="space-y-2.5">
                {invoices.map((inv) => (
                  <div
                    key={inv.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-3.5 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-[var(--pe-ink)]">
                        {inv.projectName} · {inv.amountXlm} XLM ·{" "}
                        <span className="font-mono">{inv.reference}</span> · {inv.status}
                      </p>
                      <p className="text-[11px] text-[var(--pe-muted)]">
                        {inv.matchedOperationId
                          ? `Matched op ${inv.matchedOperationId}`
                          : "Awaiting matching Stellar Testnet transfer"}
                      </p>
                    </div>
                    {inv.explorerUrl && (
                      <a
                        href={inv.explorerUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="font-mono text-xs text-[var(--pe-accent)] underline"
                      >
                        Stellar Expert
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
