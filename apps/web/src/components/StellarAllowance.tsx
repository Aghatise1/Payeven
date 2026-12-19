"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import type { StellarAllowanceDraft } from "@payfair/shared";
import styles from "../app/solana-checkout/checkout.module.css";

const AllowancePanel = dynamic(() => import("./StellarAllowancePanel"), {
  ssr: false, loading: () => <p role="status">Opening Stellar allowances…</p>,
});
const Context = createContext<(draft?: StellarAllowanceDraft) => void>(() => {});
export const useStellarAllowance = () => useContext(Context);

export function StellarAllowanceButton({ label = "Stellar allowances" }: { label?: string }) {
  const open = useStellarAllowance();
  return <button type="button" className="pe-press min-h-11 rounded-xl border border-[var(--pe-border)] px-4 text-sm font-semibold"
    onClick={() => open()}>{label}</button>;
}

export function StellarAllowanceProvider({ vaultId, children }: { vaultId: string; children: ReactNode }) {
  const [draft, setDraft] = useState<StellarAllowanceDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!draft || !dialog.current) return;
    const node = dialog.current;
    node.showModal();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { node.close(); document.body.style.overflow = overflow; };
  }, [draft]);
  return <Context.Provider value={value => setDraft(value ?? {})}>
    {children}
    {draft && <dialog ref={dialog} className={styles.sheet} aria-label="Stellar payment allowances"
      onCancel={event => { event.preventDefault(); if (!busy) setDraft(null); }}>
      <header className={styles.header}>
        <span>Stellar Testnet · Payment allowances</span>
        <button type="button" disabled={busy} aria-label="Close Stellar allowances" onClick={() => setDraft(null)}>×</button>
      </header>
      <AllowancePanel vaultId={vaultId} draft={draft} onBusy={setBusy} />
    </dialog>}
  </Context.Provider>;
}
