"use client";

import { useEffect, useState } from "react";
import type { DashboardSnapshot, PayoutAttemptRecord, PayoutDraft } from "@payfair/shared";
import { payfairApi } from "../lib/api";
import { ProjectDraftReview } from "./ProjectDraftReview";
import styles from "./TransferReview.module.css";

type Props = {
  vaultId: string;
  transferId?: string;
  messageId: string;
  prompt: string;
  previousApproval: boolean;
  walletAddress?: string | null;
  onConnected?: (snapshot: DashboardSnapshot) => void;
};

type Status = "loading" | "unknown" | "pending" | "failed" | PayoutAttemptRecord | PayoutDraft;

// Old chats have no draft ID. Only surface a unique matching receipt as a
// read-only reference. Never reconstruct an actionable transfer from prose.
async function restore({vaultId, transferId, messageId, prompt, previousApproval}: Props): Promise<Status> {
  const project = "direct_" + vaultId;
  if (!transferId && !previousApproval) return "unknown";
  const {attempts} = await payfairApi.listPayoutAttempts(vaultId, project);
  const rows = attempts.filter(a => a.projectId === project && a.vaultId === vaultId && a.network === "STELLAR_TESTNET");
  if (!transferId) {
    const request = prompt.trim().match(/^send\s+([0-9]+(?:\.\d{1,7})?)\s*xlm\s+to\s+(?:this\s+address\s*:?\s*)?(G[A-Z2-7]{55})[.]?$/i);
    if (!request || !/^a_\d{13}$/.test(messageId)) return "unknown";
    const time = Number(messageId.slice(2));
    const [whole, fraction = ""] = request[1].split(".");
    const amount = BigInt(whole) * 10000000n + BigInt(fraction.padEnd(7, "0"));
    const matches = rows.filter(a => {
      const delay = Date.parse(a.createdAt) - time;
      const op = a.verifiedOperations[0];
      return a.status === "CONFIRMED" && delay >= 0 && delay <= 600000 &&
        a.verifiedOperations.length === 1 && op.to === request[2].toUpperCase() &&
        op.asset === "XLM" && op.amountStroops === String(amount);
    });
    return matches.length === 1 ? matches[0] : "unknown";
  }
  const related = rows.filter(a => a.draftId === transferId);
  const receipt = related.find(a => a.status === "CONFIRMED");
  if (receipt) return receipt;
  if (related.some(a => a.status === "SUBMITTED_PENDING")) return "pending";
  const {draft} = await payfairApi.getProjectPayoutDraft(vaultId, transferId);
  return draft.id === transferId && draft.projectId === project ? draft : "unknown";
}

export function SavedTransfer(props: Props) {
  const {vaultId, transferId, messageId, prompt, previousApproval} = props;
  const [state, setState] = useState<Status>("loading");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setState("loading");
    restore({vaultId, transferId, messageId, prompt, previousApproval})
      .then(value => { if (active) setState(value); })
      .catch(() => { if (active) setState("failed"); });
    return () => { active = false; };
  }, [vaultId, transferId, messageId, prompt, previousApproval, retry]);

  if (typeof state !== "string" && "recipients" in state) {
    return <ProjectDraftReview initialDraft={state} vaultId={vaultId} walletAddress={props.walletAddress} onConnected={props.onConnected} />;
  }
  return <section className={styles.glass} aria-live="polite">
    <div className={styles.network}>Stellar Testnet</div>
    {typeof state === "string" ? <>
      <p className="mt-2">{{
        loading: "Checking transfer status...",
        pending: "Pending confirmation. Check Projects before retrying.",
        failed: "Transfer status unavailable. Check Projects before retrying.",
        unknown: "Earlier transfer request. See Projects for the current status."
      }[state]}</p>
      {(state === "failed" || state === "pending") &&
        <button type="button" className="mt-2 underline" onClick={() => setRetry(n => n+1)}>Refresh status</button>}
    </> : <>
      <p className="mt-2 font-semibold">{!transferId && "Matching receipt: "}Confirmed on Stellar Testnet</p>
      {state.verifiedOperations.map(op => <div key={op.operationId}>
        <div className={styles.amount}>{op.amountXlm} XLM</div>
        <p className="mt-2 text-[var(--pe-muted)]">Recipient</p>
        <p className="font-mono">{op.to}</p>
      </div>)}
      {state.chargedFeeXlm && <p className="mt-3">Fee paid: {state.chargedFeeXlm} XLM</p>}
      {state.submittedTxHash && <p className="mt-2 font-mono text-[var(--pe-muted)]">Transaction: {state.submittedTxHash}</p>}
    </>}
  </section>;
}
