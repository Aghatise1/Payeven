"use client";

import {useEffect, useRef, useState} from "react";
import {PublicKey} from "@solana/web3.js";
import bs58 from "bs58";
import {rpc} from "@/lib/solanaClient";
import {connect, connections, provider, solWallets, type SolWallet} from "@/lib/connectedWallets";
import {checkSignature, display, opposite, quoteSwap, receipt, type Asset, type SwapQuote, type SwapRecord} from "@/lib/devnetSwap";
import styles from "../app/solana-checkout/checkout.module.css";

type Props = {vaultId:string; initial:{from:Asset; value:string}; storageKey:string; onBusy:(busy:boolean)=>void};

export default function DevnetSwap({vaultId,initial,storageKey,onBusy}:Props) {
  const [wallet,setWallet] = useState<SolWallet>(()=>connections(vaultId).keys().next().value ?? "Phantom");
  const [from,setFrom] = useState(initial.from);
  const [value,setValue] = useState(initial.value);
  const [quote,setQuote] = useState<SwapQuote>();
  const [status,setStatus] = useState("");
  const [error,setError] = useState("");
  const [pending,setPending] = useState<SwapRecord|null>(()=>{
    try {return JSON.parse(sessionStorage.getItem(storageKey) || "null");} catch {return null;}
  });
  const [result,setResult] = useState<Awaited<ReturnType<typeof receipt>>>(null);
  const lock = useRef(false);

  useEffect(()=>{
    if(!quote) return;
    const timer = setTimeout(()=>{setQuote(undefined);setError("Quote expired. Review a new rate.");},quote.expires-Date.now());
    return ()=>clearTimeout(timer);
  },[quote]);

  async function run(label:string, action:()=>Promise<void>){
    if(lock.current) return;
    lock.current=true;onBusy(true);setStatus(label);setError("");
    try {await action();}
    catch(e){setError(e instanceof Error ? e.message : "Wallet request cancelled.");}
    finally{lock.current=false;onBusy(false);setStatus("");}
  }

  async function verify(record:SwapRecord){
    const confirmed = await receipt(rpc,record);
    if(!confirmed) {setError("Confirmation pending. Check again without resending.");return;}
    sessionStorage.removeItem(storageKey);
    setResult(confirmed);
  }

  async function review(){
    const {publicKey} = await connect(vaultId,wallet,connections(vaultId).get(wallet));
    setQuote(await quoteSwap(rpc,new PublicKey(publicKey.toBase58()),from,value));
  }

  async function sign(q:SwapQuote){
    const signer=provider(wallet);
    if(!signer?.publicKey?.toBase58() || signer.publicKey.toBase58()!==q.owner.toBase58() || connections(vaultId).get(wallet)!==q.owner.toBase58())
      throw Error("Wallet changed. Reconnect and review a new quote.");
    if(Date.now()>=q.expires) throw Error("Quote expired.");
    setQuote(undefined);
    const signed = await signer.signTransaction(q.tx);
    checkSignature(q,signed);
    if(!signer.publicKey?.toBase58() || signer.publicKey.toBase58()!==q.owner.toBase58() || !signed.signature) throw Error("Wallet changed during signing.");
    const signature=bs58.encode(signed.signature);
    const record:SwapRecord={signature,message:q.message,owner:q.owner.toBase58(),from:q.from,
      input:String(q.input),minimum:String(q.minimum),deposit:q.deposit,lastValidBlockHeight:q.block.lastValidBlockHeight};
    if(sessionStorage.getItem(storageKey)) throw Error("Check your previous swap before continuing.");
    sessionStorage.setItem(storageKey,JSON.stringify(record));
    setPending(record);setStatus("Confirming on Devnet…");
    try {
      const id = await rpc.sendRawTransaction(signed.serialize(),{maxRetries:2,preflightCommitment:"confirmed"});
      if(id!==signature) throw Error("Unexpected transaction ID.");
      await Promise.race([rpc.confirmTransaction({...q.block,signature},"confirmed"),new Promise(resolve=>setTimeout(resolve,16000))]);
    } catch { /* A lost RPC reply does not mean the swap failed. Verify the original signature. */ }
    await verify(record);
  }

  return <section className={styles.panel}>
    <h2 className={styles.title}>{pending ? result?.received ? "Swap confirmed" : "Swap status" : "Swap SOL and USDC"}</h2>
    {pending ? <div className={styles.result}>
      {result?.received && <><strong>{result.received}</strong><p>Sent {display(BigInt(pending.input),pending.from)} · Fee {result.fee}</p></>}
      {result?.error && <p role="alert">{result.error}</p>}
      <a target="_blank" rel="noreferrer" href={"https://explorer.solana.com/tx/"+encodeURIComponent(pending.signature)+"?cluster=devnet"}>View on Solana Explorer ↗</a>
      {!result && <div className="mt-4"><button disabled={!!status} onClick={()=>run("Checking…",()=>verify(pending))}>Check status</button></div>}
    </div> : <form className={styles.form} onSubmit={e=>{e.preventDefault();if(!quote)void run("Checking Devnet…",review);}}>
      <fieldset disabled={!!status} className="grid min-w-0 gap-3" onChange={()=>{setQuote(undefined);setError("");}}>
        <label>Wallet<select className="min-h-11 rounded-xl bg-[var(--pe-subtle)] px-3" value={wallet} onChange={e=>setWallet(e.target.value as SolWallet)}>
          {solWallets.map(w=><option key={w}>{w}</option>)}</select></label>
        <label>Swap direction<select className="min-h-11 rounded-xl bg-[var(--pe-subtle)] px-3" value={from} onChange={e=>{setFrom(e.target.value as Asset);setValue("");}}>
          <option value="SOL">SOL → USDC</option><option value="USDC">USDC → SOL</option></select></label>
        <label>You send ({from})<input required inputMode="decimal" value={value} placeholder="0.00" onChange={e=>setValue(e.target.value)}/></label>
      </fieldset>
      <p className="text-sm">Raydium · Devnet tokens only. This pool’s rate differs from the market price.</p>
      {quote ? <div className={styles.result}>
        <p>Estimated receipt</p><strong>{display(quote.output,opposite(from))}</strong>
        <p>Minimum {display(quote.minimum,opposite(from))} · 0.5% slippage</p>
        <p className="text-sm">Fee {display(BigInt(quote.fee),"SOL")} · Refundable during swap {display(BigInt(quote.rent),"SOL")}</p>
        {quote.deposit>0 && <p>New token account deposit {display(BigInt(quote.deposit),"SOL")}</p>}
        <p className="break-all text-xs">{quote.owner.toBase58()}</p>
        <button type="button" disabled={!!status} onClick={()=>run("Waiting for approval…",()=>sign(quote))}>Approve in {wallet}</button>
      </div> : <button type="submit" disabled={!!status}>Review swap</button>}
    </form>}
    {status && <p role="status">{status}</p>}
    {error && <p className="break-words" role="alert">{error}</p>}
  </section>;
}
