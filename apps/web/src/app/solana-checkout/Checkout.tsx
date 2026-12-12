"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Connection, type PublicKey, type Transaction } from "@solana/web3.js";
import bs58 from "bs58";
import { assertQuotedTransfer, createQuote, DEVNET_RPC, formatSol, makeTransfer, MAX_NETWORK_FEE, verifyTransfer, type CheckoutQuote } from "@/lib/solanaCheckout";
import styles from "./checkout.module.css";

type Wallet = {
  connect(): Promise<{ publicKey: PublicKey }>;
  signTransaction(transaction: Transaction): Promise<Transaction>;
};
type PendingTransfer = { signature: string; sender: string; lastValidBlockHeight: number };
type Receipt = NonNullable<Awaited<ReturnType<typeof verifyTransfer>>>;

const rpc = new Connection(DEVNET_RPC, { commitment: "confirmed", disableRetryOnRateLimit: true });
const PENDING_KEY = "payeven-solana-checkout-pending";
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const explorer = (signature: string) => "https://explorer.solana.com/tx/" + signature + "?cluster=devnet";

export default function Checkout() {
  const [amount, setAmount] = useState("30.00");
  const [recipient, setRecipient] = useState("");
  const [quote, setQuote] = useState<CheckoutQuote>();
  const [pending, setPending] = useState<PendingTransfer>();
  const [receipt, setReceipt] = useState<Receipt>();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const locked = useRef(false);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(PENDING_KEY);
      if (!saved) return;
      const previous = JSON.parse(saved) as { transfer: PendingTransfer; quote: CheckoutQuote };
      setAmount(previous.quote.usd.toFixed(2));
      setRecipient(previous.quote.recipient);
      setQuote(previous.quote);
      setPending(previous.transfer);
    } catch {
      // The checkout remains usable when browser storage is blocked.
    }
  }, []);

  function clearTransfer() {
    setPending(undefined);
    setQuote(undefined);
    try {
      sessionStorage.removeItem(PENDING_KEY);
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
      const response = await fetch("/api/solana-checkout/quote", { cache: "no-store" });
      if (!response.ok) throw new Error("CoinGecko pricing is unavailable. A live quote is required to continue.");
      const market = await response.json() as { priceUsd: number; fetchedAt: string };
      setQuote(createQuote(amount, recipient, market.priceUsd, market.fetchedAt));
    });
  }

  async function checkTransfer(transfer: PendingTransfer, currentQuote: CheckoutQuote) {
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
    void run("Connecting to Phantom…", async () => {
      const wallet = (window as Window & { phantom?: { solana?: Wallet } }).phantom?.solana;
      if (!wallet) throw new Error("Open this checkout in a browser with Phantom and enable Solana Devnet.");
      const { publicKey } = await wallet.connect();
      const block = await rpc.getLatestBlockhash("confirmed");
      const transaction = makeTransfer(currentQuote, publicKey, block.blockhash);
      setBusy("Review and sign the Devnet transfer in Phantom…");
      const signed = await wallet.signTransaction(transaction);
      if (signed.recentBlockhash !== block.blockhash || !signed.signature || !signed.verifySignatures()) {
        throw new Error("Phantom did not return a valid signature for this Devnet transfer.");
      }
      assertQuotedTransfer(signed, publicKey.toBase58(), currentQuote);
      const { value: fee } = await rpc.getFeeForMessage(signed.compileMessage(), "confirmed");
      if (fee === null) throw new Error("The network fee could not be verified. Get a fresh quote.");
      if (fee > MAX_NETWORK_FEE) throw new Error("The network fee exceeds the checkout limit.");
      if (Date.now() >= currentQuote.expiresAt) throw new Error("The quote expired before submission. Get a fresh quote.");
      const serialized = signed.serialize();
      const transfer = {
        signature: bs58.encode(signed.signature),
        sender: publicKey.toBase58(),
        lastValidBlockHeight: block.lastValidBlockHeight,
      };
      setBusy("Submitting to Solana Devnet…");
      setPending(transfer);
      try {
        sessionStorage.setItem(PENDING_KEY, JSON.stringify({ transfer, quote: currentQuote }));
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
    setError("");
  }

  return (
    <main className={styles.page} id="main-content">
      <header className={styles.header}>
        <a href="/">PayEven</a>
        <span>Solana Devnet</span>
      </header>
      <section className={styles.panel} aria-labelledby="checkout-title">
        <h1 id="checkout-title">Pay a bill with SOL</h1>
        <p>Convert a sample household bill into SOL and approve a test transfer in Phantom.</p>
        <form onSubmit={requestQuote} className={styles.form}>
          <label>
            Bill amount (USD)
            <input required inputMode="decimal" value={amount} disabled={!!busy || !!pending} onChange={event => {
              setAmount(event.target.value);
              setQuote(undefined);
            }} />
          </label>
          <label>
            Recipient Solana wallet
            <input required autoComplete="off" spellCheck={false} maxLength={44} value={recipient}
              disabled={!!busy || !!pending} onChange={event => {
                setRecipient(event.target.value);
                setQuote(undefined);
              }} />
          </label>
          {!pending && <button disabled={!!busy} type="submit">{busy === "Getting quote…" ? busy : "Get SOL quote"}</button>}
        </form>
        {quote && (
          <section className={styles.result} aria-label="CoinGecko quote">
            <h2>Payment quote</h2>
            <strong>{formatSol(quote.lamports)} SOL</strong>
            <p>{money.format(quote.usd)} bill · {money.format(quote.rate)} USD per SOL · before network fees</p>
            <a href="https://www.coingecko.com/en/coins/solana" target="_blank" rel="noreferrer">Market data by CoinGecko ↗</a>
            <p>CoinGecko supplies the mainnet reference price. Devnet SOL has no monetary value and this transfer does not pay a real bill.</p>
            {!pending && <button type="button" disabled={!!busy} onClick={() => pay(quote)}>Approve in Phantom</button>}
          </section>
        )}
        {pending && quote && (
          <section className={styles.result} aria-label="Solana receipt">
            <h2>{receipt ? "Transfer confirmed" : "Waiting for Solana confirmation"}</h2>
            {receipt && <p>{formatSol(receipt.lamports)} SOL sent · {formatSol(receipt.fee)} SOL network fee</p>}
            <p className={styles.address}>To {quote.recipient}</p>
            <a href={explorer(pending.signature)} target="_blank" rel="noreferrer">View transaction on Solana Explorer ↗</a>
            <button type="button" disabled={!!busy} onClick={receipt ? reset : () => {
              void run("Checking Solana…", async () => { await checkTransfer(pending, quote); });
            }}>{receipt ? "Start another checkout" : "Check confirmation"}</button>
          </section>
        )}
        {busy && <p role="status">{busy}</p>}
        {error && <p role="alert" className={styles.error}>{error}</p>}
      </section>
    </main>
  );
}
