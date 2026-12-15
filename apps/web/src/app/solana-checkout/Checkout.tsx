"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { PublicKey, Transaction } from "@solana/web3.js";
import bs58 from "bs58";
import type { CheckoutQuote, verifyTransfer } from "@/lib/solanaCheckout";
import { formatSol } from "@/lib/formatSol";
import type { Payment } from "@/components/SolPayment";
import styles from "./checkout.module.css";

import {connect,connections,solWallets,type SolWallet} from "@/lib/connectedWallets";
type PendingTransfer = { signature: string; sender: string; lastValidBlockHeight: number };
type Receipt = NonNullable<Awaited<ReturnType<typeof verifyTransfer>>>;

const loadClient = () => import("@/lib/solanaClient");

const explorer = (signature: string) => "https://explorer.solana.com/tx/" + signature + "?cluster=devnet";

import {describeRate,useNairaRate} from "@/lib/useNairaRate";
export default function Checkout({ vaultId, initial, storageKey, onDone }: {
  vaultId: string; initial: Payment; storageKey: string; onDone: () => void;
}) {
  const [providerName,setProviderName]=useState<SolWallet>(initial.wallet ?? [...connections(vaultId).keys()][0] ?? "Phantom");
  const [bill, setBill] = useState(initial.bill);
  const [amount, setAmount] = useState(initial.usd ?? "");
  const [recipient, setRecipient] = useState("");
  const [quote, setQuote] = useState<CheckoutQuote>();
  const [pending, setPending] = useState<PendingTransfer>();
  const [receipt, setReceipt] = useState<Receipt>();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    if (!quote || pending) return;
    const timer = window.setTimeout(() => setExpired(true), Math.max(0, quote.expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [quote, pending]);
  const fx=useNairaRate(!!bill && !pending && (!quote || expired));
  useEffect(()=>{
    if(bill && !pending && (!quote || expired)) setAmount(fx ? (bill.ngn/fx.rate).toFixed(2) : "");
  },[fx,bill,pending,quote,expired]);
  const locked = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    void loadClient().catch(() => {});
    return () => { active.current = false; };
  }, []);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(storageKey);
      if (!saved) return;
      const previous = JSON.parse(saved) as { transfer: PendingTransfer; quote: CheckoutQuote; bill?: Payment["bill"] };
      setBill(previous.bill);
      setAmount(previous.quote.usd.toFixed(2));
      setRecipient(previous.quote.recipient);
      setQuote(previous.quote);
      setPending(previous.transfer);
    } catch {
      // The checkout remains usable when browser storage is blocked.
    }
  }, [storageKey]);

  function clearTransfer() {
    setPending(undefined);
    setQuote(undefined);
    try {
      sessionStorage.removeItem(storageKey);
    } catch {
      // The current page can still clear its checkout state.
    }
  }

  async function run(label: string, action: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(label);
    setError("");
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong. Try again.");
    } finally {
      locked.current = false;
      setBusy("");
    }
  }

  function requestQuote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run("Getting quote…", async () => {
      setQuote(undefined);
      if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(recipient)) throw new Error("Enter a valid Solana wallet address.");
      const response = await fetch("/api/solana-checkout/quote", { cache: "no-store" });
      if (!response.ok) throw new Error("CoinGecko pricing is unavailable. A live quote is required to continue.");
      const market = await response.json() as { priceUsd: number; fetchedAt: string };
      setExpired(false);
      const { createQuote } = await loadClient();
      setQuote(createQuote(amount, recipient, market.priceUsd, market.fetchedAt));
    });
  }

  async function checkTransfer(transfer: PendingTransfer, currentQuote: CheckoutQuote) {
    const { rpc, verifyTransfer } = await loadClient();
    const status = await rpc.getSignatureStatus(transfer.signature, { searchTransactionHistory: true });
    if (status.value?.err) {
      clearTransfer();
      throw new Error("The transfer failed. Get a new quote to try again.");
    }
    const verified = await verifyTransfer(rpc, transfer.signature, transfer.sender, currentQuote);
    if (verified) {
      setReceipt(verified);
      return true;
    }
    if (!status.value && await rpc.getBlockHeight("confirmed") > transfer.lastValidBlockHeight) {
      clearTransfer();
      throw new Error("The transfer failed or expired. Get a new quote to try again.");
    }
    return false;
  }

  function pay(currentQuote: CheckoutQuote) {
    void run("Connecting to " + providerName + "…", async () => {
      const {wallet,publicKey}=await connect(vaultId,providerName,connections(vaultId).get(providerName));
      const { rpc, makeTransfer, assertQuotedTransfer, MAX_NETWORK_FEE } = await loadClient();
      const block = await rpc.getLatestBlockhash("confirmed");
      const transaction = makeTransfer(currentQuote, publicKey, block.blockhash);
      setBusy("Review and sign the Devnet transfer in " + providerName + "…");
      if (!active.current) return;
      const signed = await wallet.signTransaction(transaction);
      if (signed.recentBlockhash !== block.blockhash || !signed.signature || !signed.verifySignatures()) {
        throw new Error("Your wallet did not return a valid signature for this Devnet transfer.");
      }
      assertQuotedTransfer(signed, publicKey.toBase58(), currentQuote);
      const { value: fee } = await rpc.getFeeForMessage(signed.compileMessage(), "confirmed");
      if (fee === null) throw new Error("The network fee could not be verified. Get a fresh quote.");
      if (fee > MAX_NETWORK_FEE) throw new Error("The network fee exceeds the checkout limit.");
      if (Date.now() >= currentQuote.expiresAt) throw new Error("The quote expired before submission. Get a fresh quote.");
      if (!active.current) return;
      const serialized = signed.serialize();
      const transfer = {
        signature: bs58.encode(signed.signature),
        sender: publicKey.toBase58(),
        lastValidBlockHeight: block.lastValidBlockHeight,
      };
      setBusy("Submitting to Solana Devnet…");
      setPending(transfer);
      try {
        sessionStorage.setItem(storageKey, JSON.stringify({ transfer, quote: currentQuote, bill }));
      } catch {
        // The signature is still available on this page if storage is blocked.
      }
      try {
        await rpc.sendRawTransaction(serialized, { preflightCommitment: "confirmed", maxRetries: 3 });
      } catch {
        throw new Error("Solana did not acknowledge the submission. Check the signature status before retrying.");
      }
      setBusy("Checking Solana…");
      for (let attempt = 0; attempt < 5; attempt++) {
        if (await checkTransfer(transfer, currentQuote)) return;
        if (attempt < 4) await new Promise(resolve => setTimeout(resolve, 1200));
      }
    });
  }

  function reset() {
    setReceipt(undefined);
    clearTransfer();
    onDone();
    setError("");
  }

  return (
    <section className={styles.panel} aria-labelledby="checkout-title">
        <h2 id="checkout-title" className={styles.title}>{bill ? bill.title : "Send SOL"}</h2>
        {bill && <p>₦{bill.ngn.toLocaleString("en-NG")}{!pending && " · "+describeRate(fx)}. This test transfer leaves the bill scheduled.</p>}
        <form onSubmit={requestQuote} className={styles.form}>
          <label>
            Amount (USD)
            <input readOnly={!!bill} required inputMode="decimal" pattern="[0-9]+([.][0-9]{1,2})?" value={amount} disabled={!!busy || !!pending} onChange={event => {
              setError("");
              setAmount(event.target.value);
              setQuote(undefined);
            }} />
          </label>
          <label>
            Recipient Solana wallet
            <textarea required rows={2} autoComplete="off" autoCapitalize="none" spellCheck={false} value={recipient}
              disabled={!!busy || !!pending} onChange={event => {
                setError("");
                setRecipient(event.target.value.trim());
                setQuote(undefined);
              }} />
          </label>
          {!pending && <button disabled={!!busy || (!!bill && !fx)} type="submit" aria-live="polite">{busy === "Getting quote…" ? busy : "Get SOL quote"}</button>}
        </form>
        {!pending && <label>Signing wallet <select className="min-h-11 rounded-lg bg-[var(--pe-subtle)] px-3" value={providerName} disabled={!!busy} onChange={e=>setProviderName(e.target.value as SolWallet)}>
          {solWallets.map(name=><option key={name}>{name}</option>)}
        </select></label>}
        {quote && (
          <section className={styles.result} aria-label="CoinGecko quote" aria-live="polite">
            <div className={styles.quoteHeading}>
              <h2>Payment quote</h2>
              <span className={styles.source}>Source: <a href="https://www.coingecko.com/" target="_blank" rel="noreferrer">CoinGecko</a></span>
            </div>
            <strong>{formatSol(quote.lamports)} SOL</strong>
            <p className={styles.source}>${quote.usd.toFixed(2)} ÷ ${quote.rate.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 8 })} per SOL · before fees</p>
            {!pending && <p className={styles.source}>Devnet only · No real bill is paid.</p>}
            {!pending && expired && <p role="status">Quote expired. Get a new SOL quote.</p>}
            {!pending && !expired && <button type="button" disabled={!!busy} onClick={() => pay(quote)}>Approve in {providerName}</button>}
          </section>
        )}
        {pending && quote && (
          <section className={styles.result} aria-label="Solana receipt" aria-live="polite">
            <h2>{receipt ? "Transfer confirmed" : "Waiting for Solana confirmation"}</h2>
            {receipt && <p>{formatSol(receipt.lamports)} SOL sent · {formatSol(receipt.fee)} SOL network fee</p>}
            <p className={styles.address}>To {quote.recipient}</p>
            <a href={explorer(pending.signature)} target="_blank" rel="noreferrer">View transaction on Solana Explorer ↗</a>
            <button type="button" disabled={!!busy} onClick={receipt ? reset : () => {
              void run("Checking Solana…", async () => { await checkTransfer(pending, quote); });
            }}>{receipt ? "Done" : "Check confirmation"}</button>
          </section>
        )}
        {busy && busy !== "Getting quote…" && <p role="status">{busy}</p>}
        {error && <p role="alert" className={styles.error}>{error}</p>}
      </section>

  );
}
