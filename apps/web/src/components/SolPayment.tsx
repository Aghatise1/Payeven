"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import styles from "../app/solana-checkout/checkout.module.css";

export type Payment = { wallet?: import("@/lib/connectedWallets").SolWallet; usd?: string; bill?: { title: string; ngn: number } };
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
  const storageKey = "payeven-solana-checkout-pending:" + vaultId;
  useEffect(() => {
    try {
      if (sessionStorage.getItem(storageKey)) open({});
    } catch { /* Private browsing can disable storage. */ }
  }, [storageKey]);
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
    {payment && <dialog ref={dialog} className={styles.sheet} aria-label="Solana payment"
      onCancel={event => { event.preventDefault(); open(null); }}>
      <header className={styles.header}>
        <span>Solana Devnet</span>
        <button type="button" aria-label="Close payment" onClick={() => open(null)}>×</button>
      </header>
      <Checkout vaultId={vaultId} initial={payment} storageKey={storageKey} onDone={() => open(null)} />
    </dialog>}
  </PaymentContext.Provider>;
}
