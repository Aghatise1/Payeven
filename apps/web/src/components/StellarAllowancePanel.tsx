"use client";

import { useEffect, useRef, useState } from "react";
import type {
  StellarAllowanceConfirmation, StellarAllowanceDraft, StellarAllowanceRequest,
  StellarAllowanceState, StellarAllowanceTerms, StellarPreparedAllowance,
} from "@payfair/shared";
import { payfairApi } from "../lib/api";

const TESTNET = "Test SDF Network ; September 2015";
const field = "w-full min-h-11 rounded-xl border border-[var(--pe-border)] bg-[var(--pe-canvas)] px-3 py-2 text-sm";
const button = "pe-press min-h-11 rounded-xl border border-[var(--pe-border)] px-4 text-sm font-semibold disabled:opacity-40";
const primary = button + " bg-[var(--pe-accent)] text-[var(--pe-accent-ink)]";
const dateText = (seconds: number) => new Date(seconds * 1000).toLocaleString();
const dateInput = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
const explorer = (hash: string) => "https://stellar.expert/explorer/testnet/tx/" + hash;
type Pending = Pick<StellarPreparedAllowance, "contractId" | "action" | "hash" | "expiresAt">;
type Receipt = Pending & { status: StellarAllowanceConfirmation["status"]; ledger?: number; receiptUrl?: string | null };
type Stored = { contracts: string[]; pending?: Pending; history: Receipt[] };
type Review = { request: StellarAllowanceRequest; prepared: StellarPreparedAllowance };
const empty: Stored = { contracts: [], history: [] };

function readStored(key: string): Stored {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return empty;
    const value = JSON.parse(raw) as Stored;
    if (!Array.isArray(value.contracts) || !Array.isArray(value.history)) return empty;
    return value;
  } catch { return empty; }
}

export default function StellarAllowancePanel({ vaultId, draft, onBusy }: {
  vaultId: string; draft: StellarAllowanceDraft; onBusy: (busy: boolean) => void;
}) {
  const key = "payeven-stellar-allowance:" + vaultId;
  const [stored, setStored] = useState<Stored>(empty);
  const storedRef = useRef<Stored>(empty);
  const [config, setConfig] = useState<boolean>();
  const [signer, setSigner] = useState("");
  const [agent, setAgent] = useState("");
  const [recipient, setRecipient] = useState(draft.recipient ?? "");
  const [amount, setAmount] = useState(draft.paymentAmount ?? "");
  const [budget, setBudget] = useState("");
  const [interval, setInterval] = useState(String(draft.intervalDays ?? 30));
  const [firstDue, setFirstDue] = useState(() => dateInput(new Date(Date.now() + 10 * 60_000)));
  const [expiry, setExpiry] = useState(() => dateInput(new Date(Date.now() + 90 * 86_400_000)));
  const [contractId, setContractId] = useState("");
  const [state, setState] = useState<StellarAllowanceState>();
  const [operationAmount, setOperationAmount] = useState("");
  const [review, setReview] = useState<Review>();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const lock = useRef(false);
  const alive = useRef(true);
  const reviewSection = useRef<HTMLElement>(null);
  useEffect(() => { if (review) reviewSection.current?.focus(); }, [review]);

  useEffect(() => {
    alive.current = true;
    const previous = readStored(key);
    storedRef.current = previous;
    setStored(previous);
    setContractId(previous.contracts[0] ?? previous.pending?.contractId ?? "");
    void payfairApi.stellarAllowanceConfig(vaultId).then(result => {
      if (alive.current) setConfig(result.configured);
    }).catch(() => { if (alive.current) { setConfig(false); setError("Could not check Stellar allowance availability."); } });
    void payfairApi.stellarAllowanceRecords(vaultId).then(records => {
      if (!alive.current) return;
      const prev = storedRef.current;
      const mergedContracts = [...new Set([...records.contracts, ...prev.contracts])].slice(0, 50);
      const dbHistory: Receipt[] = records.events
        .filter(e => e.status !== "pending")
        .map(e => ({
          hash: e.txHash,
          contractId: e.contractId,
          action: e.action,
          expiresAt: e.expiresAt,
          status: e.status,
          ledger: e.ledger ?? undefined,
          receiptUrl: e.receiptUrl,
        }));
      const seen = new Set(dbHistory.map(h => h.hash));
      const mergedHistory = [...dbHistory, ...prev.history.filter(h => !seen.has(h.hash))].slice(0, 50);
      const next: Stored = { ...prev, contracts: mergedContracts, history: mergedHistory };
      save(next);
      if (!prev.contracts[0] && mergedContracts[0]) setContractId(mergedContracts[0]);
    }).catch(() => {});
    return () => { alive.current = false; };
  }, [key, vaultId]);

  function save(next: Stored) {
    localStorage.setItem(key, JSON.stringify(next)); // Require durable tracking before broadcast.
    storedRef.current = next;
    if (alive.current) setStored(next);
  }

  async function run(label: string, action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setBusy(label); onBusy(true); setError(""); setNotice("");
    try { await action(); }
    catch (cause) { if (alive.current) setError(cause instanceof Error ? cause.message : "Stellar request failed."); }
    finally { lock.current = false; if (alive.current) { setBusy(""); onBusy(false); } }
  }

  async function connect() {
    const wallet = await import("@stellar/freighter-api");
    const network = await wallet.getNetworkDetails();
    if (network.error || network.networkPassphrase !== TESTNET) throw new Error("Set your Stellar wallet to Testnet first.");
    const result = await wallet.requestAccess();
    if (result.error || !result.address) throw new Error("Wallet connection was declined or unavailable.");
    setSigner(result.address);
    setReview(undefined);
  }

  async function load(id: string) {
    setState(undefined);
    const result = await payfairApi.stellarAllowanceState(vaultId, id.trim());
    setState(result); setContractId(result.contractId);
    save({ ...storedRef.current, contracts: [...new Set([result.contractId, ...storedRef.current.contracts])].slice(0, 50) });
  }

  function createRequest(): StellarAllowanceRequest {
    const terms: StellarAllowanceTerms = {
      owner: signer, agent: agent.trim(), recipient: recipient.trim(), paymentAmount: amount.trim(),
      totalBudget: budget.trim(), firstDue: Math.floor(new Date(firstDue).getTime() / 1000),
      expiresAt: Math.floor(new Date(expiry).getTime() / 1000), intervalSeconds: Number(interval) * 86_400,
    };
    if (!signer) throw new Error("Connect the allowance owner's Stellar wallet.");
    if (!Number.isInteger(Number(interval)) || Number(interval) < 1) throw new Error("Enter a positive interval in days.");
    return { action: "create", terms };
  }

  async function prepare(request: StellarAllowanceRequest) {
    if (storedRef.current.pending) throw new Error("Check the previous transaction before reviewing another one.");
    setReview(undefined);
    const prepared = await payfairApi.prepareStellarAllowance(vaultId, request);
    setReview({ request, prepared });
  }

  async function complete(pending: Pending, result: StellarAllowanceConfirmation) {
    if (result.hash !== pending.hash) throw new Error("Transaction confirmation did not match the submitted hash.");
    if (result.status === "pending" || result.status === "unknown") {
      setNotice(result.status === "unknown" ? "Confirmation unavailable. Keep this reference and check again before submitting another transaction." : "Transaction submitted. Check for confirmation before making another payment.");
      return;
    }
    const previous = storedRef.current;
    const contracts = result.status === "confirmed" ? [...new Set([pending.contractId, ...previous.contracts])].slice(0, 50) : previous.contracts;
    save({ contracts, history: [{ ...pending, status: result.status, ledger: result.ledger, receiptUrl: result.receiptUrl ?? null }, ...previous.history.filter(item => item.hash !== pending.hash)].slice(0, 50) });
    if (result.status === "confirmed") {
      setNotice("Confirmed on Stellar Testnet.");
      setContractId(pending.contractId);
      await load(pending.contractId).catch(() => { setState(undefined); setNotice("Confirmed on Stellar Testnet. Refresh the allowance to view its current state."); });
    } else {
      setNotice(result.status === "expired" ? "The network did not confirm the transaction before expiry." : "The network rejected or failed the transaction.");
    }
  }

  async function checkPending() {
    const pending = storedRef.current.pending;
    if (!pending) return;
    const result = await payfairApi.stellarAllowanceConfirmation(vaultId, pending.hash, pending.expiresAt);
    await complete(pending, result);
  }

  async function signAndSubmit() {
    if (!review || storedRef.current.pending) throw new Error("Review the transaction first.");
    const { prepared } = review;
    const wallet = await import("@stellar/freighter-api");
    const network = await wallet.getNetworkDetails();
    const address = await wallet.getAddress();
    if (network.error || network.networkPassphrase !== TESTNET || address.error || address.address !== prepared.signer) {
      throw new Error("Connect the same Stellar Testnet wallet used for this review.");
    }
    if (prepared.expiresAt <= Math.floor(Date.now() / 1000)) { setReview(undefined); throw new Error("Review expired. Prepare it again."); }
    const signed = await wallet.signTransaction(prepared.unsignedXdr, { networkPassphrase: TESTNET, address: prepared.signer });
    if (signed.error || !signed.signedTxXdr || signed.signerAddress !== prepared.signer) throw new Error("The expected wallet did not sign this transaction.");
    const pending: Pending = { hash: prepared.hash, contractId: prepared.contractId, action: prepared.action, expiresAt: prepared.expiresAt };
    save({ ...storedRef.current, pending });
    setReview(undefined);
    const result = await payfairApi.submitStellarAllowance(vaultId, prepared.id, signed.signedTxXdr);
    await complete(pending, result);
  }

  const blocked = Boolean(busy || review || stored.pending || !config);
  const requestAction = (action: "fund" | "pay" | "revoke" | "withdraw") => {
    if (!state) return;
    void run("Preparing transaction…", () => prepare(action === "fund" || action === "withdraw"
      ? { action, signer, contractId: state.contractId, amount: operationAmount }
      : { action, signer, contractId: state.contractId }));
  };

  return <div className="space-y-5 p-4 sm:p-6 text-[var(--pe-ink)]">
    <div>
      <h2 className="text-lg font-semibold">Authorise recurring payments</h2>
      <p className="text-sm text-[var(--pe-muted)]">Set an exact XLM payment, recipient, spending cap and expiry. Only the approved agent can trigger a due payment. Revoke at any time.</p>
    </div>
    {config === false && <p role="status" className="rounded-xl border border-[var(--pe-border)] p-3 text-sm">Testnet contract code is awaiting configuration. You can review a draft, but signing is disabled.</p>}
    {config === undefined && <p role="status">Checking Stellar availability…</p>}
    <button type="button" className={button} disabled={!!busy || !!review || !!stored.pending || !config}
      onClick={() => void run("Connecting wallet…", connect)}>{signer ? "Switch Stellar wallet" : "Connect Stellar wallet"}</button>
    {signer && <p className="break-all text-xs text-[var(--pe-muted)]">Connected: {signer}</p>}

    {stored.pending && <section className="pe-glass-panel rounded-xl p-4 space-y-2">
      <h3 className="font-semibold">Awaiting confirmation</h3>
      <p className="text-sm">Last submitted: {stored.pending.action}</p>
      <a href={explorer(stored.pending.hash)} target="_blank" rel="noreferrer" className="break-all text-xs underline">{stored.pending.hash}</a>
      <button type="button" className={primary} disabled={!!busy} onClick={() => void run("Checking confirmation…", checkPending)}>Check confirmation</button>
    </section>}

    <section className="pe-glass-panel rounded-xl p-4 space-y-4">
      <h3 className="font-semibold">New payment allowance</h3>
      <fieldset className="space-y-3" disabled={!!busy || !!review || !!stored.pending}>
        <label className="block text-sm">Recipient Stellar address<input className={field} value={recipient} onChange={e => setRecipient(e.target.value)} placeholder="G…" /></label>
        <label className="block text-sm">Authorised agent address<input className={field} value={agent} onChange={e => setAgent(e.target.value)} placeholder="G…" /></label>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-sm">Each payment (XLM)<input className={field} inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></label>
          <label className="block text-sm">Total spending limit (XLM)<input className={field} inputMode="decimal" value={budget} onChange={e => setBudget(e.target.value)} /></label>
          <label className="block text-sm">Every (days)<input type="number" min="1" step="1" className={field} value={interval} onChange={e => setInterval(e.target.value)} /></label>
          <label className="block text-sm">First due<input type="datetime-local" className={field} value={firstDue} onChange={e => setFirstDue(e.target.value)} /></label>
          <label className="block text-sm">Expiry<input type="datetime-local" className={field} value={expiry} onChange={e => setExpiry(e.target.value)} /></label>
        </div>
      </fieldset>
      <button type="button" className={primary} disabled={blocked || !signer} onClick={() => void run("Preparing allowance…", async () => prepare(createRequest()))}>Review allowance</button>
      <p className="text-xs text-[var(--pe-muted)]">Creation and funding require separate wallet signatures. A connected agent can trigger a due payment; automatic cloud execution will be enabled only after the Testnet integration is proven.</p>
    </section>

    <section className="pe-glass-panel rounded-xl p-4 space-y-3">
      <h3 className="font-semibold">Manage allowance</h3>
      {stored.contracts.length > 0 && <label className="block text-sm">Saved allowances<select className={field} value={contractId} disabled={!!busy || !!review || !!stored.pending} onChange={e => { setContractId(e.target.value); setState(undefined); }}>
        <option value="">Select allowance</option>{stored.contracts.map(id => <option key={id} value={id}>{id}</option>)}
      </select></label>}
      <label className="block text-sm">Contract address<input className={field} value={contractId} disabled={!!busy || !!review || !!stored.pending} onChange={e => { setContractId(e.target.value); setState(undefined); }} placeholder="C…" /></label>
      <button className={button} type="button" disabled={blocked || !contractId} onClick={() => void run("Loading allowance…", () => load(contractId))}>Refresh allowance</button>
      {state && <div className="space-y-3">
        <p className="text-sm font-semibold">{state.revoked ? "Revoked" : Date.now() / 1000 >= state.expiresAt ? "Expired" : "Active"} · {state.balance} XLM available</p>
        <dl className="grid gap-2 text-sm">
          <div><dt className="text-[var(--pe-muted)]">Recipient</dt><dd className="break-all">{state.recipient}</dd></div>
          <div><dt className="text-[var(--pe-muted)]">Owner / agent</dt><dd className="break-all">{state.owner}<br />{state.agent}</dd></div>
          <div><dt className="text-[var(--pe-muted)]">Payment and schedule</dt><dd>{state.paymentAmount} XLM every {state.intervalSeconds / 86_400} days</dd></div>
          <div><dt className="text-[var(--pe-muted)]">Spent / limit</dt><dd>{state.spent} / {state.totalBudget} XLM</dd></div>
          <div><dt className="text-[var(--pe-muted)]">Next due / expiry</dt><dd>{dateText(state.nextDue)} / {dateText(state.expiresAt)}</dd></div>
        </dl>
        {signer === state.owner && <label className="block text-sm">Fund or withdraw amount (XLM)<input className={field} inputMode="decimal" value={operationAmount} disabled={!!busy || !!review || !!stored.pending} onChange={e => setOperationAmount(e.target.value)} /></label>}
        <div className="flex flex-wrap gap-2">
          {signer === state.owner && <>
            <button type="button" className={button} disabled={blocked || state.revoked || Date.now() / 1000 >= state.expiresAt} onClick={() => requestAction("fund")}>Fund</button>
            <button type="button" className={button} disabled={blocked || state.revoked} onClick={() => requestAction("revoke")}>Revoke</button>
            <button type="button" className={button} disabled={blocked || (!state.revoked && Date.now() / 1000 < state.expiresAt)} onClick={() => requestAction("withdraw")}>Withdraw</button>
          </>}
          {signer === state.agent && <button type="button" className={primary} disabled={blocked || state.revoked || Date.now() / 1000 < state.nextDue || Date.now() / 1000 >= state.expiresAt} onClick={() => requestAction("pay")}>Review due payment</button>}
        </div>
      </div>}
    </section>

    {review && <section ref={reviewSection} tabIndex={-1} className="pe-glass-panel rounded-xl p-4 space-y-3" aria-label="Review Stellar transaction">
      <h3 className="font-semibold">Review {review.request.action}</h3>
      <dl className="grid gap-2 text-sm">
        <div><dt className="text-[var(--pe-muted)]">Network fee (maximum)</dt><dd>{review.prepared.feeXlm} XLM</dd></div>
        <div><dt className="text-[var(--pe-muted)]">Signer</dt><dd className="break-all">{review.prepared.signer}</dd></div>
        <div><dt className="text-[var(--pe-muted)]">Contract</dt><dd className="break-all">{review.prepared.contractId}</dd></div>
        {review.request.action === "create" ? <>
          <div><dt className="text-[var(--pe-muted)]">Recipient</dt><dd className="break-all">{review.request.terms.recipient}</dd></div>
          <div><dt className="text-[var(--pe-muted)]">Agent</dt><dd className="break-all">{review.request.terms.agent}</dd></div>
          <div><dt className="text-[var(--pe-muted)]">Amount / limit</dt><dd>{review.request.terms.paymentAmount} / {review.request.terms.totalBudget} XLM</dd></div>
          <div><dt className="text-[var(--pe-muted)]">Schedule</dt><dd>Every {review.request.terms.intervalSeconds / 86_400} days from {dateText(review.request.terms.firstDue)} until {dateText(review.request.terms.expiresAt)}</dd></div>
        </> : "amount" in review.request ? <div><dt className="text-[var(--pe-muted)]">Amount</dt><dd>{review.request.amount} XLM</dd></div> :
          review.request.action === "pay" && state ? <div><dt className="text-[var(--pe-muted)]">Due payment</dt><dd>{state.paymentAmount} XLM to {state.recipient}</dd></div> : null}
      </dl>
      <div className="flex flex-wrap gap-2"><button type="button" className={primary} disabled={!!busy} onClick={() => void run("Waiting for wallet signature…", signAndSubmit)}>Approve in Stellar wallet</button>
      <button type="button" className={button} disabled={!!busy} onClick={() => setReview(undefined)}>Dismiss</button></div>
      <p className="text-xs text-[var(--pe-muted)]">Testnet tokens have no monetary value. Review expires at {dateText(review.prepared.expiresAt)}.</p>
    </section>}

    <section className="space-y-2">
      <h3 className="font-semibold">Transaction history</h3>
      {stored.history.length === 0 ? <p className="text-sm text-[var(--pe-muted)]">No confirmed or failed allowance transactions recorded on this device.</p> : stored.history.map(item => <div key={item.hash} className="rounded-xl border border-[var(--pe-border)] p-3 text-sm">
        <span className="font-semibold capitalize">{item.action} · {item.status}{item.ledger ? ` · Ledger #${item.ledger}` : ""}</span>
        <a className="block break-all text-xs underline" href={explorer(item.hash)} target="_blank" rel="noreferrer">{item.hash}</a>
        {item.receiptUrl && <span className="mt-1 block text-xs text-[var(--pe-muted)]">Receipt saved to PayEven history</span>}
      </div>)}
    </section>
    {busy && <p role="status">{busy}</p>}
    {notice && <p role="status" className="text-sm">{notice}</p>}
    {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
  </div>;
}
