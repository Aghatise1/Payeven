"use client";

import { useEffect, useState } from "react";
import { connectFreighterExtension, freighterNetwork, signStellarTransactionWithFreighter } from "../lib/freighter";
import styles from "./TransferReview.module.css";
import type { PayoutDraft, DashboardSnapshot } from "@payfair/shared";
import { payfairApi } from "../lib/api";

export function ProjectDraftReview({
  vaultId,
  initialDraft,
  walletAddress, onConnected, onSettled, settlement,
  onChange,
}: {
  vaultId: string;
  initialDraft: PayoutDraft;
  walletAddress?: string | null;
  onConnected?: (snapshot: DashboardSnapshot) => void;
  onSettled?: () => void;
  settlement?: string;
  onChange?: (draft: PayoutDraft) => void;
}) {
  const [draft, setDraft] = useState<PayoutDraft>(initialDraft);
  const direct = draft.projectId.startsWith("direct_");
  const [linked, setLinked] = useState(walletAddress);
  const [result, setResult] = useState("");
  const [original, setOriginal] = useState<PayoutDraft | null>(null);
  const [checking, setChecking] = useState(direct && !settlement && initialDraft.status === "APPROVED_FOR_SIGNING");
  const locked = result || settlement || (checking ? "Checking transfer status…" : "");
  useEffect(() => {
    if (!direct || settlement || initialDraft.status !== "APPROVED_FOR_SIGNING") {
      setChecking(false);
      return;
    }
    let active = true;
    payfairApi.listPayoutAttempts(vaultId, initialDraft.projectId).then(({attempts}) => {
      if (!active) return;
      const sent = attempts.find(a => a.draftId === initialDraft.id && (a.status === "CONFIRMED" || a.status === "SUBMITTED_PENDING"));
      if (sent) setResult(sent.status === "CONFIRMED" ? "Confirmed on Stellar Testnet" : "Pending confirmation");
    }).catch(() => { if (active) setResult("Check transfer status in Projects"); }).finally(() => { if (active) setChecking(false); });
    return () => { active = false; };
  }, [direct, settlement, initialDraft.status, initialDraft.id, initialDraft.projectId, vaultId]);
  const needsConnection = !linked || !draft.walletBalanceVerified;
  const unknownBalance = draft.projectId.startsWith("direct_") && !draft.walletBalanceVerified;
  const [editing, setEditing] = useState(false);
  const [mobileFullScreen, setMobileFullScreen] = useState(false);
  const [rows, setRows] = useState(() =>
    initialDraft.recipients.map((r) => ({
      collaboratorId: r.collaboratorId,
      name: r.name,
      stellarAddress: r.stellarAddress,
      amountXlm: r.amountXlm.replace(/,/g, ""),
    }))
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function checkDestination(id: string, address: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const current = (await payfairApi.getProjectPayoutDraft(vaultId, draft.id)).draft;
      if (current.status !== "DRAFT" || current.version !== draft.version ||
          !current.recipients.some(r => r.collaboratorId === id && r.stellarAddress === address)) {
        setError("This draft changed. Open the latest review in Projects before continuing.");
        return;
      }
      await payfairApi.confirmProjectCollaborator(vaultId, draft.projectId, id, address);
      const {draft: updated} = await payfairApi.getProjectPayoutDraft(vaultId, draft.id);
      setDraft(updated);
      setRows(updated.recipients.map(r => ({
        collaboratorId: r.collaboratorId, name: r.name, stellarAddress: r.stellarAddress,
        amountXlm: r.amountXlm.replace(/,/g, ""),
      })));
      onChange?.(updated);
      setNotice("Address confirmed. No payment approved or sent.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not refresh the recipient. Reopen the draft in Projects.");
    } finally {
      setBusy(false);
    }
  }

  async function saveEdits() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { draft: updated } = await payfairApi.updateProjectPayoutDraft(vaultId, draft.id, {
        expectedVersion: draft.version,
        recipients: rows,
      });
      setDraft(updated);
      onChange?.(updated);
      setRows(
        updated.recipients.map((r) => ({
          collaboratorId: r.collaboratorId,
          name: r.name,
          stellarAddress: r.stellarAddress,
          amountXlm: r.amountXlm.replace(/,/g, ""),
        }))
      );
      setEditing(false);
      setNotice(`Draft updated to v${updated.version}. Prior approval (if any) was cleared.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update payout draft.");
    } finally {
      setBusy(false);
    }
  }

  async function openFreighter(checkOnly = false) {
    if (busy || locked) return;
    setBusy(true);
    setError("");
    setNotice("Open Freighter and unlock your wallet to continue.");
    let submitting = false;
    try {
      const wallet = await connectFreighterExtension();
      if (!wallet.publicKey || !wallet.connected) {
        throw Error(wallet.error || "Unlock Freighter and allow PayEven to connect.");
      }
      const source = wallet.publicKey;
      if (linked && source !== linked) throw Error("Switch to the linked Freighter account ending in " + linked.slice(-6) + " and try again.");
      const network = await freighterNetwork();
      if (network.error || network.networkPassphrase !== "Test SDF Network ; September 2015")
        throw Error("Switch Freighter to Stellar Testnet and try again.");
      if (draft.recipients.some(r => r.stellarAddress === source)) throw Error("The recipient is your own wallet. Check the destination.");
      if (!linked) {
        const snapshot = await payfairApi.connectFreighter(vaultId, source);
        setLinked(source);
        onConnected?.(snapshot);
      }
      if (needsConnection || checkOnly) {
        const {draft: fresh} = await payfairApi.getProjectPayoutDraft(vaultId, draft.id);
        if (fresh.version !== draft.version || fresh.status !== draft.status) throw Error("This transfer changed. Reopen the latest draft.");
        setDraft(fresh);
        onChange?.(fresh);
        setNotice(fresh.walletBalanceVerified ? "Freighter connected on Testnet. No payment requested." : "Wallet connected. Check Testnet funding and refresh the balance.");
        return;
      }
      setNotice("Checking your balance and recipient…");
      const approved = draft.status === "APPROVED_FOR_SIGNING" ? draft :
        (await payfairApi.approveProjectPayoutDraft(vaultId, draft.id, draft.version)).draft;
      setDraft(approved);
      onChange?.(approved);
      const {attempt, networkPassphrase} = await payfairApi.preparePayoutTransaction(vaultId, approved.id, {
        expectedVersion: approved.version, sourceAccount: source,
      });
      if (networkPassphrase !== network.networkPassphrase || attempt.sourceAccount !== source ||
          attempt.draftId !== approved.id || attempt.draftVersion !== approved.version ||
          attempt.approvalHash !== approved.approvalHash || attempt.network !== "STELLAR_TESTNET")
        throw Error("Wallet details changed. Reopen the transfer.");
      setNotice("Check the amount, address and fee in Freighter. Signing sends this Testnet transfer.");
      const signed = await signStellarTransactionWithFreighter(attempt.unsignedXdr, networkPassphrase, source);
      if (!signed.signedXdr || signed.error || (signed.signerAddress && signed.signerAddress !== source)) {
        const reason = signed.error || "Freighter did not sign with the selected account.";
        await payfairApi.rejectPayoutAttempt(vaultId, attempt.id, reason);
        throw Error(reason + " Nothing sent.");
      }
      submitting = true;
      setNotice("Waiting for Stellar Testnet confirmation…");
      const {attempt: final} = await payfairApi.submitPayoutAttempt(vaultId, attempt.id, signed.signedXdr);
      setResult(final.status === "CONFIRMED" ? "Confirmed on Stellar Testnet" :
        final.status === "SUBMITTED_PENDING" ? "Pending confirmation" : "Check transfer status");
      setNotice(final.status === "CONFIRMED" ? "Receipt available in Projects → Direct transfers." :
        "Check the status in Projects before retrying.");
      onSettled?.();
    } catch (err) {
      setNotice("");
      if (submitting) setResult("Check transfer status");
      setError(submitting ? "Confirmation unavailable. Check Projects before retrying." :
        err instanceof Error ? err.message : "Unlock Freighter and reconnect your Testnet wallet.");
    } finally {
      setBusy(false);
    }
  }

  async function approveLocalReview() {
    if (direct) return openFreighter();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { draft: approved } = await payfairApi.approveProjectPayoutDraft(vaultId, draft.id, draft.version);
      setDraft(approved);
      onChange?.(approved);
      setNotice(`Version ${approved.version} approved for review. No funds sent. Open Projects to sign in Freighter.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not approve payout draft.");
    } finally {
      setBusy(false);
    }
  }

  async function cancelDraft() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { draft: cancelled } = await payfairApi.cancelProjectPayoutDraft(vaultId, draft.id);
      setDraft(cancelled);
      onChange?.(cancelled);
      setEditing(false);
      setNotice("Payout draft cancelled. No funds were moved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not cancel payout draft.");
    } finally {
      setBusy(false);
    }
  }

  async function openOriginal() {
    if (!draft.matchingApprovalId || busy) return;
    setBusy(true);
    setError("");
    try {
      const {draft: prior} = await payfairApi.getProjectPayoutDraft(vaultId, draft.matchingApprovalId);
      if (prior.status !== "APPROVED_FOR_SIGNING" || prior.projectId !== draft.projectId ||
          prior.totalStroops !== draft.totalStroops || prior.recipients.length !== 1 ||
          prior.recipients[0].stellarAddress !== draft.recipients[0]?.stellarAddress) {
        setError("The original changed. Check the latest status in Projects → Direct transfers.");
        return;
      }
      setOriginal(prior);
    } catch {
      setError("Could not load the original transfer. Check Projects → Direct transfers.");
    } finally { setBusy(false); }
  }

  if (original) return <ProjectDraftReview key={original.id} initialDraft={original} vaultId={vaultId}
    walletAddress={linked} onConnected={onConnected} onSettled={onSettled} onChange={onChange} />;

  const hasShortfall = BigInt(draft.shortfallStroops) > 0n;
  const cancelled = draft.status === "CANCELLED";

  return (
    <section
      aria-label={`Payout review for ${draft.projectName}`}
      className={(direct ? styles.glass + " " : "") + (
        mobileFullScreen
          ? "fixed inset-0 z-50 flex flex-col justify-between overflow-y-auto bg-[var(--pe-bg)] p-4 text-xs text-[var(--pe-ink)] sm:static sm:inset-auto sm:z-auto sm:block sm:w-full sm:space-y-3 sm:rounded-xl sm:border sm:border-[var(--pe-border-strong)] sm:bg-[var(--pe-card)] sm:p-3.5"
          : "w-full space-y-3 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-card)] p-3.5 text-xs text-[var(--pe-ink)]"
      )}
    >
      <div className="space-y-3">
      {mobileFullScreen && (
        <div className="flex items-center justify-between gap-2 border-b border-[var(--pe-border)] pb-3 sm:hidden">
          <button
            type="button"
            onClick={() => setMobileFullScreen(false)}
            className="min-h-11 rounded-lg border border-[var(--pe-border-strong)] px-3 text-xs font-medium"
          >
            Back
          </button>
          <span className="font-semibold">Review payout</span>
          {!locked && !cancelled && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void cancelDraft()}
              className="min-h-11 rounded-lg border border-red-500/40 px-3 text-xs font-medium text-red-600 dark:text-red-300"
            >
              Cancel
            </button>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          {direct ? <>
            <p className={styles.network}>Stellar Testnet</p>
            <p className={styles.amount}>{draft.totalXlm} <span>XLM</span></p>
            <p className="text-xs text-[var(--pe-muted)]">{locked || (cancelled ? "Cancelled" : draft.status === "APPROVED_FOR_SIGNING" ? "Approved · Awaiting wallet" : "Direct transfer")}</p>
          </> : <>
          <p className="font-semibold">{draft.projectName} · Payout Review</p>
          <p className="text-[11px] text-[var(--pe-muted)]">
            Draft v{draft.version} · {draft.asset} · {draft.status === "APPROVED_FOR_SIGNING" ? "Approved (no broadcast)" : draft.status === "CANCELLED" ? "Cancelled" : "Editable draft"}
          </p></>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!mobileFullScreen && (
            <button
              type="button"
              onClick={() => setMobileFullScreen(true)}
              className="min-h-11 rounded-lg border border-[var(--pe-border-strong)] px-3 text-xs font-medium sm:hidden"
            >
              Full screen
            </button>
          )}
          {!locked && !cancelled && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setEditing((v) => !v)}
              className="min-h-11 rounded-lg border border-[var(--pe-border-strong)] px-3 text-xs font-medium hover:border-[var(--pe-accent)] disabled:opacity-50"
            >
              {editing ? "Close edit" : "Edit amounts"}
            </button>
          )}
        </div>
      </div>

      <div className="space-y-2">
        {(editing ? rows : draft.recipients).map((r, idx) => (
          <div
            key={`${r.stellarAddress}-${idx}`}
            className={styles.recipient + " flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--pe-border)] bg-[var(--pe-subtle)] px-3 py-2"}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="font-medium">{direct ? "Recipient" : r.name}</p>
                {!editing && "verified" in r && !r.verified && (
                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-400">
                    Check address
                  </span>
                )}
              </div>
              <p className="select-all break-all font-mono text-xs text-[var(--pe-muted)]">
                {r.stellarAddress}
              </p>
              {!locked && !editing && draft.status === "DRAFT" && "verified" in r && (
                r.verified ? <p className="mt-1 text-[var(--pe-muted)]">Address confirmed by you</p>
                : r.collaboratorId ? (
                  <div className="mt-2 space-y-2">
                    <p>Check the full address. Confirmation also applies to future payments here.</p>
                    <button type="button" disabled={busy}
                      onClick={() => void checkDestination(r.collaboratorId!, r.stellarAddress)}
                      className="min-h-11 rounded-lg border border-[var(--pe-border-strong)] px-3 font-semibold text-[var(--pe-accent)] disabled:opacity-50">
                      Confirm address
                    </button>
                  </div>
                ) : <p>Match this address to a recipient in Projects first.</p>
              )}
            </div>
            {editing ? (
              <div className="flex items-center gap-2">
                <input
                  aria-label={`Amount in XLM for ${r.name}`}
                  inputMode="decimal"
                  value={rows[idx]?.amountXlm ?? ""}
                  onChange={(e) => {
                    const val = e.target.value;
                    setRows((prev) => prev.map((item, i) => (i === idx ? { ...item, amountXlm: val } : item)));
                  }}
                  className="w-24 min-h-11 rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-canvas)] px-2 font-mono text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pe-accent)]"
                />
                {rows.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
                    className="min-h-11 rounded-lg border border-[var(--pe-border)] px-2.5 text-[11px] text-[var(--pe-muted)] hover:text-[var(--pe-ink)]"
                  >
                    Remove
                  </button>
                )}
              </div>
            ) : (
              (!direct || draft.recipients.length > 1) && <strong className="font-mono">{r.amountXlm} XLM</strong>
            )}
          </div>
        ))}
      </div>

      <dl className="grid grid-cols-2 gap-2 rounded-lg border border-[var(--pe-border)] bg-[var(--pe-subtle)]/60 p-2.5 text-[11px]">
        <div>
          <dt className="text-[var(--pe-muted)]">{direct ? "Total with est. fee" : "Total payout"}</dt>
          <dd className="font-mono font-semibold">{direct ? draft.totalWithFeeXlm : draft.totalXlm} XLM</dd>
        </div>
        <div>
          <dt className="text-[var(--pe-muted)]">Estimated fee</dt>
          <dd className="font-mono font-semibold">{draft.estimatedFeeXlm} XLM</dd>
        </div>
        <div>
          <dt className="text-[var(--pe-muted)]">
            {unknownBalance ? "Wallet balance" : draft.walletBalanceVerified ? "Spendable balance" : "Project allocation (estimate)"}
          </dt>
          <dd className="font-mono font-semibold">{unknownBalance ? "Unavailable" : draft.spendableXlm + " XLM"}</dd>
        </div>
        <div>
          <dt className="text-[var(--pe-muted)]">{unknownBalance ? "Remaining after" : hasShortfall ? "Shortfall" : "Remaining after"}</dt>
          <dd className="font-mono font-semibold">
            {unknownBalance ? "Unavailable" : hasShortfall ? `${draft.shortfallXlm} XLM` : `${draft.remainingAfterXlm} XLM`}
          </dd>
        </div>
      </dl>

      {direct ? !locked && !cancelled && (
        <p className="text-xs text-[var(--pe-muted)]">{needsConnection ?
          "Connect or unlock Freighter on Stellar Testnet to check your balance." :
          "Check the final fee in Freighter. Signing there sends the transfer."}</p>
      ) : <p className="text-[11px] text-[var(--pe-muted)]">{draft.accountingDisclosure}</p>}
      {!locked && !unknownBalance && draft.approvalBlockedReason && draft.status === "DRAFT" && !draft.unverifiedRecipients.length && (
        <p role="note" className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-700 dark:text-amber-300">
          {draft.approvalBlockedReason}
        </p>
      )}

      {direct && !locked && !cancelled && !editing && !needsConnection && (
        <button type="button" disabled={busy} onClick={() => void openFreighter(true)}
          className="min-h-11 px-2 text-xs font-semibold underline underline-offset-4 disabled:opacity-50">
          Check wallet connection
        </button>
      )}
      {!locked && !cancelled && (
        <div className="flex flex-wrap gap-2">
          {editing ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void saveEdits()}
              className="min-h-11 rounded-lg bg-[var(--pe-accent)] px-3.5 text-xs font-semibold text-[var(--pe-accent-ink)] disabled:opacity-50"
            >
              {busy ? "Saving…" : "Save edits"}
            </button>
          ) : draft.matchingApprovalId ? (
            <button type="button" disabled={busy} onClick={() => void openOriginal()}
              className="min-h-11 rounded-lg bg-[var(--pe-accent)] px-3.5 text-xs font-semibold text-[var(--pe-accent-ink)] disabled:opacity-40">
              Open original transfer
            </button>
          ) : (
            <button
              type="button"
              disabled={busy || (direct ? !needsConnection && (!draft.canApprove && draft.status !== "APPROVED_FOR_SIGNING") : !draft.canApprove)}
              onClick={() => void approveLocalReview()}
              className="min-h-11 rounded-lg bg-[var(--pe-accent)] px-3.5 text-xs font-semibold text-[var(--pe-accent-ink)] disabled:opacity-40"
            >
              {direct ? busy ? "Working…" : needsConnection ? linked ? "Reconnect Freighter" : "Connect Freighter" :
                draft.status === "APPROVED_FOR_SIGNING" ? "Open Freighter" : "Approve & open Freighter" :
                draft.status === "APPROVED_FOR_SIGNING" ? "Approved (v" + draft.version + ")" : "Approve review"}
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void cancelDraft()}
            className="min-h-11 rounded-lg border border-[var(--pe-border-strong)] px-3.5 text-xs font-medium disabled:opacity-50"
          >
            Cancel draft
          </button>
        </div>
      )}

      {notice && <p role="status" className="text-[11px] text-[var(--pe-ink)]">{notice}</p>}
      {error && <p role="alert" className="text-[11px] text-red-500">{error}</p>}
      </div>
    </section>
  );
}
