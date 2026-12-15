"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import styles from "../app/solana-checkout/checkout.module.css";

const Swap = dynamic(() => import("./DevnetSwap"), {ssr:false,loading:()=> <p role="status">Opening swap…</p>});
export type Payment = { swap?: {from:"SOL"|"USDC";value:string}; wallet?: import("@/lib/connectedWallets").SolWallet; usd?: string; bill?: { title: string; ngn: number } };
const PaymentContext = createContext<(payment: Payment) => void>(() => {});
export const useSolPayment = () => useContext(PaymentContext);
const loadCheckout = () => import("../app/solana-checkout/Checkout");
export function preparePayment() {
  void loadCheckout().catch(() => {});
}
const Checkout = dynamic(loadCheckout, {
  ssr: false, loading: () => <p role="status">Opening payment…</p>,
});

export function SolPaymentProvider({ vaultId, children }: { vaultId: string; children: ReactNode }) {
  const [payment, open] = useState<Payment | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy,setBusy] = useState(false);
  const swapKey = "payeven-swap:" + vaultId;
  const storageKey = "payeven-solana-checkout-pending:" + vaultId;
  useEffect(() => {
    try {
      if (sessionStorage.getItem(storageKey)) open({});
      else if (sessionStorage.getItem(swapKey)) open({swap:{from:"SOL",value:""}});
    } catch { /* Private browsing can disable storage. */ }
  }, [storageKey,swapKey]);
  useEffect(() => {
    if (!payment) return;
    const node = dialog.current!;
    node.showModal();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      node.close();
      document.body.style.overflow = previous;
    };
  }, [payment]);
  return <PaymentContext.Provider value={open}>
    {children}
    {payment && <dialog ref={dialog} className={styles.sheet} aria-label={payment.swap ? "Solana swap" : "Solana payment"}
      onCancel={event => { event.preventDefault(); if(!busy) open(null); }}>
      <header className={styles.header}>
        <span>Solana Devnet</span>
        <button type="button" disabled={busy} aria-label={payment.swap ? "Close swap" : "Close payment"} onClick={() => open(null)}>×</button>
      </header>
      {payment.swap ? <Swap vaultId={vaultId} initial={payment.swap} storageKey={swapKey} onBusy={setBusy}/> : <Checkout vaultId={vaultId} initial={payment} storageKey={storageKey} onDone={() => open(null)} />}
    </dialog>}
  </PaymentContext.Provider>;
}
