"use client";

import { useCallback, useEffect, useState } from "react";
import type {
  DashboardSnapshot,
  PayoutAttemptRecord,
  PayoutDraft,
  ProjectCollaborator,
  ProjectInvoiceRecord,
  ProjectRecord,
  WalletReserveSnapshot,
} from "@payfair/shared";
import { ApiRequestError, payfairApi, type ProjectJob } from "@/lib/api";
import {
  connectFreighterExtension,
  signStellarTransactionWithFreighter,
} from "@/lib/freighter";
import { ProjectDraftReview } from "./ProjectDraftReview";

export function ProjectsWorkspace({
  snapshot,
  onNotify,
}: {
  snapshot: DashboardSnapshot;
  onNotify?: (text: string, txUrl?: string | null) => void;
}) {
  const vaultId = snapshot.vault.id;
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [collaborators, setCollaborators] = useState<ProjectCollaborator[]>([]);
  const [drafts, setDrafts] = useState<PayoutDraft[]>([]);
  const [attempts, setAttempts] = useState<PayoutAttemptRecord[]>([]);
  const [invoices, setInvoices] = useState<ProjectInvoiceRecord[]>([]);

  const [signingAccount, setSigningAccount] = useState<string>(
    snapshot.vault.stellarPublicKey || ""
  );
  const [walletSource, setWalletSource] = useState<"freighter" | "vault">(
    snapshot.vault.stellarPublicKey ? "vault" : "freighter"
  );
  const [reserveSnap, setReserveSnap] = useState<WalletReserveSnapshot | null>(null);
  const [walletNotice, setWalletNotice] = useState("");

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [statusMsg, setStatusMsg] = useState("");

  // Create project form
  const [projName, setProjName] = useState("");
  const [clientName, setClientName] = useState("");

  // Add collaborator form
  const [colName, setColName] = useState("");
  const [colRole, setColRole] = useState("");
  const [colAddr, setColAddr] = useState("");

  // Invoice form
  const [invAmount, setInvAmount] = useState("1000");
  const [invDesc, setInvDesc] = useState("Client shoot payment");

  // Quick draft form
  const [draftAmounts, setDraftAmounts] = useState<Record<string, string>>({});

  // Savings earmark form
  const [savingsAmount, setSavingsAmount] = useState("200");

  const [jobs,setJobs] = useState<ProjectJob[]>([]);
  const [jobsError,setJobsError] = useState("");
  const native = jobs.find(j=>j.projectId===selectedId);
  useEffect(()=>{
    let stopped=false;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const list=await payfairApi.projectJobs(vaultId);
        if(stopped) return;
        setJobs(list);
        setJobsError("");
        if(!list.some(j=>["scheduled","processing","pending"].includes(j.state))) return;
      } catch (err) {
        if (stopped) return;
        if (err instanceof ApiRequestError && err.status===404) {
          setJobsError("Automatic payouts are unavailable. Refresh after the PayEven API is updated.");
          return;
        }
        setJobsError("Could not refresh PayEven payouts. Check wallet activity before sending again.");
      }
      timer=setTimeout(refresh,10000);
    }
    void refresh();
    return ()=>{stopped=true;clearTimeout(timer);};
  },[vaultId]);
  async function cancelScheduled(job:ProjectJob) {
    setBusy(true);
    setError("");
    try {
      await payfairApi.cancelProjectPay(vaultId,job.id);
      setJobs(await payfairApi.projectJobs(vaultId));
      setStatusMsg("Payout cancelled. To change the plan, send Bob a new instruction with the same project name.");
    } catch {setError("Could not confirm cancellation. Refresh and check before retrying.");}
    finally {setBusy(false);}
  }

  const loadProjects = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { projects: list } = await payfairApi.listProjects(vaultId);
      setProjects(list);
      setSelectedId((prev) => (prev && list.some((p) => p.id === prev) ? prev : list[0]?.id ?? ""));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load projects.");
    } finally {
      setLoading(false);
    }
  }, [vaultId]);

  const loadProjectDetail = useCallback(
    async (projectId: string) => {
      if (!projectId) {
        setCollaborators([]);
        setDrafts([]);
        setAttempts([]);
        setInvoices([]);
        return;
      }
      try {
        const [colsRes, draftsRes, attemptsRes, invRes] = await Promise.all([
          payfairApi.listProjectCollaborators(vaultId, projectId),
          payfairApi.listProjectPayoutDrafts(vaultId, projectId),
          payfairApi.listPayoutAttempts(vaultId, projectId),
          payfairApi.listProjectInvoices(vaultId, projectId),
        ]);
        setCollaborators(colsRes.collaborators);
        setDrafts(draftsRes.drafts);
        setAttempts(attemptsRes.attempts);
        setInvoices(invRes.invoices);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load project details.");
      }
    },
    [vaultId]
  );

  const refreshReserveSnapshot = useCallback(
    async (pubKey: string) => {
      if (!pubKey || pubKey.length !== 56) {
        setReserveSnap(null);
        return;
      }
      try {
        const { snapshot: snap } = await payfairApi.getStellarAccountSnapshot(vaultId, pubKey);
        setReserveSnap(snap);
        if (!snap) {
          setWalletNotice("Account is not funded on Stellar Testnet yet. Fund with Friendbot before signing.");
        } else {
          setWalletNotice("");
        }
      } catch {
        setReserveSnap(null);
        setWalletNotice("Could not reach Stellar Testnet Horizon to verify live reserves.");
      }
    },
    [vaultId]
  );

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  useEffect(() => {
    void loadProjectDetail(selectedId);
  }, [selectedId, loadProjectDetail]);

  useEffect(() => {
    if (signingAccount) void refreshReserveSnapshot(signingAccount);
  }, [signingAccount, refreshReserveSnapshot]);

  const selectedProject = projects.find((p) => p.id === selectedId) ?? null;

  async function handleConnectFreighter() {
    setBusy(true);
    setError("");
    const res = await connectFreighterExtension();
    setBusy(false);
    if (!res.connected || !res.publicKey) {
      setError(res.error || "Freighter connection was not completed.");
      return;
    }
    setSigningAccount(res.publicKey);
    setWalletSource("freighter");
    setStatusMsg(`Connected Freighter Testnet account ${res.publicKey.slice(0, 6)}…${res.publicKey.slice(-6)}.`);
    await refreshReserveSnapshot(res.publicKey);
  }

  async function handleCreateProject(e: React.FormEvent) {
    e.preventDefault();
    if (!projName.trim()) return;
    setBusy(true);
    setError("");
    setStatusMsg("");
    try {
      const { project } = await payfairApi.createProject(vaultId, {
        name: projName.trim(),
        clientName: clientName.trim() || null,
      });
      setProjName("");
      setClientName("");
      await loadProjects();
      setSelectedId(project.id);
      setStatusMsg(`Created project "${project.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create project.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddCollaborator(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedProject || !colName.trim() || !colAddr.trim()) return;
    setBusy(true);
    setError("");
    setStatusMsg("");
    try {
      await payfairApi.addProjectCollaborator(vaultId, selectedProject.id, {
        name: colName.trim(),
        role: colRole.trim() || null,
        stellarAddress: colAddr.trim(),
      });
      setColName("");
      setColRole("");
      setColAddr("");
      await loadProjectDetail(selectedProject.id);
      setStatusMsg("Collaborator added as unconfirmed. Explicitly confirm their Stellar address before approving payouts.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add collaborator.");
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmCollaborator(col: ProjectCollaborator) {
    if (!selectedProject) return;
    setBusy(true);
    setError("");
    try {
      await payfairApi.confirmProjectCollaborator(
        vaultId,
        selectedProject.id,
        col.id,
        col.stellarAddress
      );
      await loadProjectDetail(selectedProject.id);
      setStatusMsg(`Confirmed destination for ${col.name} (user-confirmed; not independently proven on-chain).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not confirm destination.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateInvoice(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedProject) return;
    if (!signingAccount) {
      setError("Connect Freighter on Stellar Testnet first so the invoice has a destination address.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { invoice } = await payfairApi.createProjectInvoice(vaultId, selectedProject.id, {
        destinationAddress: signingAccount,
        amountXlm: invAmount.trim(),
        clientLabel: selectedProject.clientName,
        description: invDesc.trim() || null,
      });
      await loadProjectDetail(selectedProject.id);
      setStatusMsg(`Created invoice ${invoice.reference} for ${invoice.amountXlm} XLM.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create invoice.");
    } finally {
      setBusy(false);
    }
  }

  async function handleReconcileInvoice(inv: ProjectInvoiceRecord) {
    if (!selectedProject) return;
    setBusy(true);
    setError("");
    try {
      const res = await payfairApi.reconcileProjectInvoice(vaultId, inv.id);
      await loadProjects();
      await loadProjectDetail(selectedProject.id);
      if (res.notification) {
        setStatusMsg(res.notification);
        onNotify?.(res.notification, res.invoice.explorerUrl);
      } else if (res.matched) {
        setStatusMsg(`Invoice ${inv.reference} is already matched and credited.`);
      } else {
        setStatusMsg(
          `No matching incoming ${inv.amountXlm} XLM Testnet payment found yet for reference ${inv.reference}.`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not check Stellar Testnet for invoice payment.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateDraft(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedProject) return;
    const recipients = collaborators
      .map((c) => ({
        collaboratorId: c.id,
        name: c.name,
        stellarAddress: c.stellarAddress,
        amountXlm: (draftAmounts[c.id] || "").trim(),
      }))
      .filter((r) => r.amountXlm && Number(r.amountXlm) > 0);
    if (recipients.length === 0) {
      setError("Enter a positive XLM amount for at least one collaborator.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await payfairApi.createProjectPayoutDraft(vaultId, {
        projectId: selectedProject.id,
        recipients,
      });
      setDraftAmounts({});
      await loadProjectDetail(selectedProject.id);
      setStatusMsg("Created review-only payout draft. No payment has been sent.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create payout draft.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSignWithFreighter(draft: PayoutDraft) {
    if (!signingAccount) {
      setError("Connect your Stellar Testnet Freighter wallet before signing.");
      return;
    }
    setBusy(true);
    setError("");
    setStatusMsg("");
    try {
      const { attempt, networkPassphrase } = await payfairApi.preparePayoutTransaction(vaultId, draft.id, {
        expectedVersion: draft.version,
        sourceAccount: signingAccount,
      });
      const signed = await signStellarTransactionWithFreighter(
        attempt.unsignedXdr,
        networkPassphrase,
        signingAccount
      );
      if (signed.error || !signed.signedXdr) {
        if (signed.rejected) {
          await payfairApi.rejectPayoutAttempt(vaultId, attempt.id, signed.error);
        }
        setError(signed.error || "Signing did not complete in Freighter.");
        await loadProjectDetail(draft.projectId);
        return;
      }
      const { attempt: finalAttempt } = await payfairApi.submitPayoutAttempt(
        vaultId,
        attempt.id,
        signed.signedXdr
      );
      await loadProjects();
      await loadProjectDetail(draft.projectId);
      await refreshReserveSnapshot(signingAccount);
      if (finalAttempt.status === "CONFIRMED") {
        const msg = `Confirmed on Stellar Testnet (${finalAttempt.verifiedOperations.length} verified operation${finalAttempt.verifiedOperations.length === 1 ? "" : "s"}, fee ${finalAttempt.chargedFeeXlm ?? "0"} XLM).`;
        setStatusMsg(msg);
        onNotify?.(msg, finalAttempt.explorerUrl);
      } else if (finalAttempt.status === "SUBMITTED_PENDING") {
        setStatusMsg("Submission is pending reconciliation on Stellar Testnet. Use 'Reconcile status' — do not resend blindly.");
      } else {
        setError(finalAttempt.errorMessage || "Transaction did not confirm on Stellar Testnet.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not prepare or submit Stellar Testnet transaction.");
    } finally {
      setBusy(false);
    }
  }

  async function handleReconcileAttempt(attempt: PayoutAttemptRecord) {
    setBusy(true);
    setError("");
    try {
      const { attempt: updated } = await payfairApi.reconcilePayoutAttempt(vaultId, attempt.id);
      await loadProjects();
      await loadProjectDetail(attempt.projectId);
      setStatusMsg(`Reconciled attempt status: ${updated.status}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reconcile attempt.");
    } finally {
      setBusy(false);
    }
  }

  async function handleEarmarkSavings(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedProject || !savingsAmount.trim()) return;
    setBusy(true);
    setError("");
    try {
      await payfairApi.recordProjectAllocation(vaultId, selectedProject.id, {
        kind: "SAVINGS_RESERVE",
        amountXlm: savingsAmount.trim(),
        note: "Producer-approved savings earmark (internal accounting only)",
      });
      await loadProjects();
      await loadProjectDetail(selectedProject.id);
      setStatusMsg(
        `Earmarked ${savingsAmount.trim()} XLM as project savings (internal accounting only; wallet holdings unchanged).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not record savings earmark.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-[var(--pe-ink)]">Projects</h2>
          <p className="mt-1 text-xs text-[var(--pe-muted)]">
            Paid a team with Bob? Select the project below to see each recipient and check the receipt. You can also cancel a scheduled payout here.
          </p>
        </div>

        {native ? <span className="text-sm font-semibold">PayEven wallet · Stellar Testnet</span> : <>
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-card)] px-3.5 py-2.5 text-xs">
          <div className="min-w-0">
            <p className="font-medium text-[var(--pe-ink)]">
              {signingAccount
                ? `${walletSource === "freighter" ? "Freighter Testnet" : "Connected Wallet"}: ${signingAccount.slice(0, 6)}…${signingAccount.slice(-6)}`
                : "No Stellar Testnet wallet connected"}
            </p>
            <p className="text-[11px] text-[var(--pe-muted)]">
              {reserveSnap
                ? `Total ${reserveSnap.totalXlm} XLM · Reserve ${reserveSnap.reserveXlm} XLM · Spendable ${reserveSnap.spendableXlm} XLM`
                : walletNotice || "Connect Freighter on Testnet to verify live reserves and sign."}
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleConnectFreighter()}
            className="min-h-11 rounded-lg bg-[var(--pe-accent)] px-3 text-xs font-semibold text-[var(--pe-accent-ink)] disabled:opacity-50"
          >
            Connect Freighter
          </button>
          {signingAccount && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void refreshReserveSnapshot(signingAccount)}
              className="min-h-11 rounded-lg border border-[var(--pe-border-strong)] px-3 text-xs font-medium text-[var(--pe-ink)]"
            >
              Refresh
            </button>
          )}
        </div>
        </>}
      </div>
      {jobsError && <p role="alert">{jobsError}</p>}
      <details className="rounded-xl border border-[var(--pe-border)] p-4 text-sm">
        <summary className="cursor-pointer font-semibold">How to pay a team with Turbo</summary>
        <p className="my-2">In Ask Bob, enable Turbo and replace each placeholder with a full Testnet address. Send one message. Use “Pay now” for an immediate payment.</p>
        <p className="rounded-lg bg-[var(--pe-subtle)] p-3">Create project Wedding. Pay in 30 minutes: Videographer 10 XLM [address], Caterer 10 XLM [address], Decorator 10 XLM [address], DJ 10 XLM [address]</p>
      </details>

      {statusMsg && (
        <p role="status" className="rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-4 py-2.5 text-xs text-[var(--pe-ink)]">
          {statusMsg}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-600 dark:text-red-300">
          {error}
        </p>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left column: Project selector & create form */}
        <div className="space-y-4 lg:col-span-4">
          <section className="rounded-2xl border border-[var(--pe-border)] bg-[var(--pe-card)] p-4 space-y-3">
            <h3 className="text-sm font-semibold text-[var(--pe-ink)]">Your projects</h3>
            {loading ? (
              <p className="text-xs text-[var(--pe-muted)]">Loading projects…</p>
            ) : projects.length === 0 ? (
              <p className="text-xs text-[var(--pe-muted)]">No projects yet. Start a PayEven project in Ask Bob, or create a manual project below for Freighter.</p>
            ) : (
              <div className="space-y-2">
                {projects.map((p) => {
                  const active = p.id === selectedId;
                  const job=jobs.find(j=>j.projectId===p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedId(p.id)}
                      className={`w-full rounded-xl border p-3 text-left transition-colors ${
                        active
                          ? "border-[var(--pe-accent)] bg-[var(--pe-subtle)]"
                          : "border-[var(--pe-border)] bg-[var(--pe-canvas)] hover:border-[var(--pe-border-strong)]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[var(--pe-ink)]">{p.name}</span>
                        <span className="font-mono text-xs font-semibold text-[var(--pe-ink)]">
                          {job ? job.total+" "+job.asset : p.id.startsWith("direct_") ? "Wallet" : p.availableXlm + " XLM"}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-[var(--pe-muted)]">
                        {job ? "PayEven · "+job.state : <>Allocated {p.allocatedXlm} · Paid {p.committedXlm} · Savings {p.savingsAllocatedXlm}</>}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          <form
            onSubmit={handleCreateProject}
            className="rounded-2xl border border-[var(--pe-border)] bg-[var(--pe-card)] p-4 space-y-3"
          >
            <h3 className="text-sm font-semibold text-[var(--pe-ink)]">Manual project with Freighter</h3>
            <p className="text-xs text-[var(--pe-muted)]">Use this for client invoices and payouts you sign yourself. Skip this form for payments made through Bob.</p>
            <div>
              <label htmlFor="proj-name" className="block text-xs font-medium text-[var(--pe-muted)]">
                Project name
              </label>
              <input
                id="proj-name"
                value={projName}
                onChange={(e) => setProjName(e.target.value)}
                placeholder="Wedding Shoot"
                required
                className="mt-1 min-h-11 w-full rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-canvas)] px-3 text-sm text-[var(--pe-ink)]"
              />
            </div>
            <div>
              <label htmlFor="proj-client" className="block text-xs font-medium text-[var(--pe-muted)]">
                Client name (optional)
              </label>
              <input
                id="proj-client"
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="Client A"
                className="mt-1 min-h-11 w-full rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-canvas)] px-3 text-sm text-[var(--pe-ink)]"
              />
            </div>
            <button
              type="submit"
              disabled={busy || !projName.trim()}
              className="min-h-11 w-full rounded-xl bg-[var(--pe-accent)] px-4 text-xs font-semibold text-[var(--pe-accent-ink)] disabled:opacity-50"
            >
              Create project
            </button>
          </form>
        </div>

        {/* Right column: Selected project workspace */}
        <div className="min-w-0 space-y-5 lg:col-span-8">
          {native ? (
            <section className="space-y-4 rounded-2xl border border-[var(--pe-border)] bg-[var(--pe-card)] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-lg font-semibold">{native.name}</h3>
                <span role="status" className="rounded-full bg-[var(--pe-subtle)] px-3 py-1 text-sm capitalize">{native.state}</span>
              </div>
              <p className="text-3xl font-semibold">{native.total} {native.asset}</p>
              <p className="text-sm">PayEven wallet · Due {new Date(native.due).toLocaleString()}</p>
              {native.rows.map(r=><div key={r.address} className="border-t border-[var(--pe-border)] pt-3">
                <div className="flex flex-wrap justify-between gap-2 font-semibold"><span>{r.role}</span><span>{r.amount} {native.asset}</span></div>
                <p className="break-all font-mono text-xs text-[var(--pe-muted)]">{r.address}</p>
              </div>)}
              {native.reason && <p className="text-sm">{native.reason}</p>}
              {native.state==="scheduled" && <>
                <p className="text-sm">Funds are checked when due. Stay signed in with Turbo on. You can close this tab. To edit the payout, cancel and send updated instructions.</p>
                <button type="button" disabled={busy} onClick={()=>void cancelScheduled(native)} className="min-h-11 rounded-xl border border-[var(--pe-border-strong)] px-4 font-semibold">Cancel scheduled payout</button>
              </>}
              {["pending","processing"].includes(native.state) && <p>Checking payment status. Do not resend.</p>}
              {native.hash && <a className="block break-all text-sm underline" href={"https://stellar.expert/explorer/testnet/tx/"+native.hash} target="_blank" rel="noreferrer">Check transaction on Stellar Expert · {native.hash}</a>}
            </section>
          ) : !selectedProject ? (
            <div className="rounded-2xl border border-[var(--pe-border)] bg-[var(--pe-card)] p-6 text-sm text-[var(--pe-muted)]">
              Create or select a project to manage client invoices, crew destinations, payout drafts, and savings earmarks.
            </div>
          ) : (
            <>
              {/* Project Financial Summary */}
              <section className="rounded-2xl border border-[var(--pe-border)] bg-[var(--pe-card)] p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-lg font-semibold text-[var(--pe-ink)]">{selectedProject.name}</h3>
                    {selectedProject.clientName && (
                      <p className="text-xs text-[var(--pe-muted)]">Client: {selectedProject.clientName}</p>
                    )}
                  </div>
                </div>
                {selectedProject.id.startsWith("direct_") ? <p className="text-sm text-[var(--pe-muted)]">Review each recipient and amount before signing with your connected Testnet wallet.</p> : <>
                <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-3">
                    <dt className="text-[11px] text-[var(--pe-muted)]">Allocated</dt>
                    <dd className="mt-0.5 font-mono text-sm font-semibold">{selectedProject.allocatedXlm} XLM</dd>
                  </div>
                  <div className="rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-3">
                    <dt className="text-[11px] text-[var(--pe-muted)]">Paid out</dt>
                    <dd className="mt-0.5 font-mono text-sm font-semibold">{selectedProject.committedXlm} XLM</dd>
                  </div>
                  <div className="rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-3">
                    <dt className="text-[11px] text-[var(--pe-muted)]">Savings earmarked</dt>
                    <dd className="mt-0.5 font-mono text-sm font-semibold">{selectedProject.savingsAllocatedXlm} XLM</dd>
                  </div>
                  <div className="rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-3">
                    <dt className="text-[11px] text-[var(--pe-muted)]">Available</dt>
                    <dd className="mt-0.5 font-mono text-sm font-semibold">{selectedProject.availableXlm} XLM</dd>
                  </div>
                </dl>
                <p className="text-[11px] text-[var(--pe-muted)]">{selectedProject.accountingDisclosure}</p>

                {/* Optional Savings Earmark (explicit approval only) */}
                <form onSubmit={handleEarmarkSavings} className="flex flex-wrap items-end gap-2 pt-1">
                  <div>
                    <label htmlFor="savings-xlm" className="block text-[11px] font-medium text-[var(--pe-muted)]">
                      Explicit savings earmark (XLM, internal accounting only)
                    </label>
                    <input
                      id="savings-xlm"
                      inputMode="decimal"
                      value={savingsAmount}
                      onChange={(e) => setSavingsAmount(e.target.value)}
                      className="mt-1 min-h-11 w-36 rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-canvas)] px-3 font-mono text-xs"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="min-h-11 rounded-lg border border-[var(--pe-border-strong)] px-3.5 text-xs font-medium text-[var(--pe-ink)] hover:border-[var(--pe-accent)]"
                  >
                    Approve savings earmark
                  </button>
                </form>
                </>}
              </section>

              {!selectedProject.id.startsWith("direct_") &&
              <section className="rounded-2xl border border-[var(--pe-border)] bg-[var(--pe-card)] p-5 space-y-4">
                <h3 className="text-sm font-semibold text-[var(--pe-ink)]">Client invoice (Stellar Testnet XLM)</h3>
                <form onSubmit={handleCreateInvoice} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <input
                    aria-label="Invoice amount in XLM"
                    inputMode="decimal"
                    value={invAmount}
                    onChange={(e) => setInvAmount(e.target.value)}
                    placeholder="1000"
                    className="min-h-11 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-canvas)] px-3 font-mono text-xs"
                  />
                  <input
                    aria-label="Invoice description"
                    value={invDesc}
                    onChange={(e) => setInvDesc(e.target.value)}
                    placeholder="Shoot invoice description"
                    className="min-h-11 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-canvas)] px-3 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="min-h-11 rounded-xl bg-[var(--pe-accent)] px-4 text-xs font-semibold text-[var(--pe-accent-ink)] disabled:opacity-50"
                  >
                    Generate invoice
                  </button>
                </form>
                {invoices.length > 0 && (
                  <div className="space-y-2">
                    {invoices.map((inv) => (
                      <div
                        key={inv.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-3 text-xs"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="font-semibold text-[var(--pe-ink)]">
                            {inv.amountXlm} XLM · Ref <span className="font-mono">{inv.reference}</span> · {inv.status}
                          </p>
                          <p className="break-all font-mono text-[10px] text-[var(--pe-muted)]">
                            Destination: {inv.destinationAddress}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {inv.status === "OPEN" && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleReconcileInvoice(inv)}
                              className="min-h-11 rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-card)] px-3 text-xs font-medium"
                            >
                              Check Testnet payment
                            </button>
                          )}
                          {inv.explorerUrl && (
                            <a
                              href={inv.explorerUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex min-h-11 items-center rounded-lg border border-[var(--pe-border-strong)] px-3 text-xs font-medium text-[var(--pe-accent)] underline"
                            >
                              Explorer receipt
                            </a>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>}

              {/* Crew / Collaborators */}
              <section className="rounded-2xl border border-[var(--pe-border)] bg-[var(--pe-card)] p-5 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--pe-ink)]">Crew &amp; confirmed destinations</h3>
                  <p className="text-[11px] text-[var(--pe-muted)]">
                    Confirming a destination records your manual review; it does not independently prove on-chain identity.
                  </p>
                </div>
                <form onSubmit={handleAddCollaborator} className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                  <input
                    aria-label="Collaborator name"
                    value={colName}
                    onChange={(e) => setColName(e.target.value)}
                    placeholder="Alex"
                    required
                    className="min-h-11 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-canvas)] px-3 text-xs"
                  />
                  <input
                    aria-label="Collaborator role"
                    value={colRole}
                    onChange={(e) => setColRole(e.target.value)}
                    placeholder="Camera (optional)"
                    className="min-h-11 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-canvas)] px-3 text-xs"
                  />
                  <input
                    aria-label="Stellar Testnet public address"
                    value={colAddr}
                    onChange={(e) => setColAddr(e.target.value)}
                    placeholder="G… (56-char Stellar address)"
                    required
                    className="min-h-11 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-canvas)] px-3 font-mono text-xs"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="min-h-11 rounded-xl bg-[var(--pe-accent)] px-3 text-xs font-semibold text-[var(--pe-accent-ink)]"
                  >
                    Add recipient
                  </button>
                </form>

                {collaborators.length > 0 && (
                  <form onSubmit={handleCreateDraft} className="space-y-2.5">
                    {collaborators.map((c) => (
                      <div
                        key={c.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-[var(--pe-ink)]">{c.name}</span>
                            {c.role && <span className="text-[11px] text-[var(--pe-muted)]">· {c.role}</span>}
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                c.verified
                                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                  : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                              }`}
                            >
                              {c.verified ? "User-confirmed" : "Unconfirmed"}
                            </span>
                          </div>
                          <p className="break-all font-mono text-[10px] text-[var(--pe-muted)]">
                            {c.stellarAddress}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {!c.verified && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleConfirmCollaborator(c)}
                              className="min-h-11 rounded-lg border border-[var(--pe-accent)] px-3 text-xs font-medium text-[var(--pe-ink)]"
                            >
                              Confirm destination
                            </button>
                          )}
                          <input
                            aria-label={`Draft payout XLM for ${c.name}`}
                            inputMode="decimal"
                            placeholder="XLM"
                            value={draftAmounts[c.id] ?? ""}
                            onChange={(e) =>
                              setDraftAmounts((prev) => ({ ...prev, [c.id]: e.target.value }))
                            }
                            className="min-h-11 w-24 rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-canvas)] px-2.5 font-mono text-xs"
                          />
                        </div>
                      </div>
                    ))}
                    <button
                      type="submit"
                      disabled={busy}
                      className="min-h-11 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-card)] px-4 text-xs font-semibold text-[var(--pe-ink)] hover:border-[var(--pe-accent)]"
                    >
                      Create review-only payout draft
                    </button>
                  </form>
                )}
              </section>

              {/* Active Payout Drafts & Wallet Signing */}
              <section className="rounded-2xl border border-[var(--pe-border)] bg-[var(--pe-card)] p-5 space-y-4">
                <h3 className="text-sm font-semibold text-[var(--pe-ink)]">Payout drafts &amp; wallet review</h3>
                {drafts.length === 0 ? (
                  <p className="text-xs text-[var(--pe-muted)]">
                    No payout drafts yet. Create one above or ask Bob in Home chat.
                  </p>
                ) : (
                  <div className="space-y-4">
                    {drafts.map((d) => (
                      <div key={`${d.id}-v${d.version}`} className="space-y-2">
                        <ProjectDraftReview vaultId={vaultId} initialDraft={d}
                          walletAddress={snapshot.vault.stellarPublicKey}
                          onConnected={s => setSigningAccount(s.vault.stellarPublicKey ?? "")}
                          onSettled={() => void loadProjectDetail(d.projectId)}
                          settlement={attempts.some(a => a.draftId === d.id && a.status === "CONFIRMED") ? "Confirmed on Stellar Testnet" :
                            attempts.some(a => a.draftId === d.id && a.status === "SUBMITTED_PENDING") ? "Pending confirmation" : undefined}
                          onChange={(next) => setDrafts(current => current.map(item =>
                            item.id === next.id && item.version <= next.version ? next : item
                          ))}
                        />
                        {!d.projectId.startsWith("direct_") && d.status === "APPROVED_FOR_SIGNING" && !attempts.some(a => a.draftId === d.id && (a.status === "CONFIRMED" || a.status === "SUBMITTED_PENDING")) && (
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={busy || !signingAccount}
                              onClick={() => void handleSignWithFreighter(d)}
                              className="min-h-11 rounded-xl bg-[var(--pe-accent)] px-4 text-xs font-semibold text-[var(--pe-accent-ink)] disabled:opacity-40"
                            >
                              Review &amp; sign in Freighter (Stellar Testnet)
                            </button>
                            <span className="text-[11px] text-[var(--pe-muted)]">
                              Local approval is not a wallet signature. Freighter signs. PayEven submits the signed transaction to Stellar Testnet.
                            </span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {attempts.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-[var(--pe-border)]">
                    <h4 className="text-xs font-semibold text-[var(--pe-ink)]">Settlement attempts &amp; receipts</h4>
                    {attempts.map((a) => (
                      <div
                        key={a.id}
                        className="rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-3 text-xs space-y-1"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold">
                            Draft v{a.draftVersion} · {a.status} · Memo <span className="font-mono">{a.memoText}</span>
                          </span>
                          <div className="flex items-center gap-2">
                            {a.status === "SUBMITTED_PENDING" && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleReconcileAttempt(a)}
                                className="min-h-11 rounded-lg border border-[var(--pe-border-strong)] px-3 text-xs font-medium"
                              >
                                Reconcile status
                              </button>
                            )}
                            {a.explorerUrl && (
                              <a
                                href={a.explorerUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="font-mono text-xs text-[var(--pe-accent)] underline"
                              >
                                Stellar Expert
                              </a>
                            )}
                          </div>
                        </div>
                        {a.chargedFeeXlm && (
                          <p className="text-[11px] text-[var(--pe-muted)]">
                            Charged network fee: {a.chargedFeeXlm} XLM · Ledger {a.ledger}
                          </p>
                        )}
                        {a.verifiedOperations.length > 0 && (
                          <ul className="space-y-0.5 text-[11px] text-[var(--pe-muted)]">
                            {a.verifiedOperations.map((op) => (
                              <li key={op.operationId} className="font-mono">
                                Op {op.operationId}: {op.recipientName} ← {op.amountXlm} XLM
                              </li>
                            ))}
                          </ul>
                        )}
                        {a.errorMessage && (
                          <p className="text-[11px] text-amber-600 dark:text-amber-300">{a.errorMessage}</p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
