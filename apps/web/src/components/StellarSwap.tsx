"use client";
import {useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {payfairApi,type BobAccount} from "../lib/api";
import {issuer,units,quoteSwap,submitSwap,type SwapInput,type SwapQuote} from "../lib/stellarSwap";

type WalletName="Freighter"|"PayEven";
export function StellarSwap({id,address:external,native,start,initial,close}:{
  id:string;address:string;native?:BobAccount;start?:WalletName;initial:SwapInput;close:()=>void
}){
  const [wallet,setWallet]=useState(start);
  const [pin,setPin]=useState("");
  const [receipt,setReceipt]=useState("");
  const own=wallet==="PayEven";
  const address=own?native?.address??"":external;
  const setup=own && !!native?.balance && !native.assets?.some(a=>a.code==="USDC" && a.issuer===issuer);
  const turbo=own && native?.turbo;
  const running=useRef(false);
  const ref=useRef<HTMLDialogElement>(null);
  const [input,setInput]=useState(initial);
  const [quote,setQuote]=useState<SwapQuote>();
  const [result,setResult]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [seconds,setSeconds]=useState(60);
  const to=input.from==="XLM"?"USDC":"XLM";
  useEffect(()=>{ref.current?.showModal();},[]);
  useEffect(()=>{
    if(!quote || result)return;
    const tick=()=>setSeconds(Math.max(0,quote.expires-Math.floor(Date.now()/1000)));
    tick();
    const timer=setInterval(tick,1000);
    return ()=>clearInterval(timer);
  },[quote,result]);
  async function available(){
    const [{snapshot},{projects}]=await Promise.all([payfairApi.getStellarAccountSnapshot(id,address),payfairApi.listProjects(id)]);
    if(!snapshot)throw Error("Check your Testnet account first.");
    // Conservatively retain all outstanding budgets, even if a payout is in review.
    return projects.reduce((left,p)=>{
      const held=BigInt(p.allocatedStroops)-BigInt(p.committedStroops);
      return p.id!=="direct_"+id && held>0n?left-held:left;
    },BigInt(snapshot.spendableStroops));
  }
  async function run(instant=false){
    if(running.current)return;
    running.current=true;
    setBusy(true);setError("");
    try{
      if(own || instant){
        if(!native?.address || !native.revision || !native.spendable)throw Error("Refresh the PayEven wallet first.");
        if(!setup && !instant && !turbo && (!quote || !seconds)){
          setQuote(await quoteSwap(native.address,input,units(native.spendable.replaceAll(",",""))));
          return;
        }
        if(!setup && !native.turbo && !quote)throw Error("Review the quote first.");
        const payment=await payfairApi.bobExchange(id,native.revision,
          setup?{op:"trustUSDC",pin}:native.turbo?{op:"swap",...input}:{op:"reviewSwap",pin,...input,minimum:quote!.minimum});
        setReceipt(payment.tx_hash);
        setResult(payment.status);
      }else if(quote && seconds){
        if(ref.current?.open)setResult(await submitSwap(quote));
      }else {
        const [priced]=await Promise.all([quoteSwap(address,input,await available()),import("@stellar/freighter-api")]);
        setQuote(priced);
      }
    }catch(e){setQuote(undefined);setError(e instanceof Error?e.message:"Check wallet history before retrying.");}
    finally{running.current=false;setBusy(false);setPin("");}
  }
  const needsPin=setup || (own && !turbo && !!quote && seconds>0);
  const hash=receipt||quote?.hash;
  const ready=native?.turbo && native.balance && native.assets?.some(a=>a.code==="USDC" && a.issuer===issuer);
  const primary="min-h-12 w-full rounded-xl bg-[var(--pe-accent)] font-semibold text-[var(--pe-accent-ink)] disabled:opacity-60";
  return createPortal(<dialog ref={ref} aria-label="Swap tokens" onCancel={e=>{if(busy)e.preventDefault();}} onClose={close}
    className="m-auto w-[min(92vw,26rem)] max-h-[90dvh] overflow-y-auto rounded-3xl bg-[var(--pe-card-solid)] text-[var(--pe-ink)] p-5 shadow-xl backdrop:bg-black/60">
    <div className="flex items-center justify-between"><h2 className="text-xl font-semibold">Swap</h2>
      <button className="min-h-11 px-2" disabled={busy} onClick={()=>ref.current?.close()}>Close</button></div>
    {!wallet?<div className="space-y-4">
      <p>Which wallet should swap {input.amount} {input.from} to {to}?</p>
      <p className="text-sm">Stellar Testnet only. USDC is a test token. Maximum fee 0.001 XLM.</p>
      <button className={primary} disabled={!native?.balance} onClick={()=>{
        setWallet("PayEven");
        if(ready)void run(true);
      }}>{ready?"PayEven Turbo - swap now":"PayEven wallet"}</button>
      <p className="text-sm">{ready?"Swaps immediately at the current Testnet quote with 0.5% tolerance.":!native?.balance?"Create or fund your PayEven wallet first.":"Review the details in PayEven."}</p>
      <button className={primary} disabled={!external} onClick={()=>setWallet("Freighter")}>Freighter - review first</button>
      {!external && <p>Connect Freighter in Wallet first.</p>}
    </div>:<>
    <p className="text-sm">{wallet} &middot; Stellar Testnet</p>
    <details className="my-3 text-xs text-[var(--pe-muted)]"><summary className="cursor-pointer">Account {address.slice(0,5)}...{address.slice(-5)} and USDC issuer</summary>
      <p className="break-all py-2">Account {address}</p><p className="break-all">USDC issuer {issuer}</p></details>
    {setup?(!result && <p>Enable USDC on PayEven first. This adds a trustline, reserves additional XLM and costs up to 0.001 XLM. It does not swap funds. Reopen Swap after confirmation.</p>):<div className="rounded-2xl bg-[var(--pe-subtle)] p-4">
      <label className="text-sm">You pay in {input.from}
        <input inputMode="decimal" disabled={busy||!!quote||!!result} className="block w-full bg-transparent py-2 text-2xl font-semibold" value={input.amount}
          onChange={e=>{setInput({...input,amount:e.target.value});setError("");}} placeholder="0.00"/></label>
      {!quote && !result && <button disabled={busy} className="min-h-11 text-sm underline" onClick={()=>{setInput({amount:"",from:to});setError("");}}>Reverse pair</button>}
      <p>Estimated return</p><strong className="text-xl">{quote?.expected??"..."} {to}</strong>
    </div>}
    {quote && <p className="my-3 text-sm">Route { [input.from,...quote.route,to].join(" > ") }<br/>Minimum {quote.minimum} {to} (0.5% tolerance)<br/>Maximum fee 0.001 XLM</p>}
    {error && <p className="my-3 text-sm" role="alert">{error}</p>}
    {result && hash?<div role="status">
      <p>{result==="confirmed"?(setup?"USDC enabled. No swap made.":"Swap confirmed on Stellar Testnet."):result==="failed"?"Transaction failed. A network fee may apply.":"Confirmation unknown. Check this hash before trying again."}</p>
      <a className="block break-all py-3 underline" target="_blank" rel="noreferrer" href={"https://stellar.expert/explorer/testnet/tx/"+hash}>{hash}</a>
    </div>:<>
      {needsPin && <label className="block py-3">App PIN
        <input type="password" inputMode="numeric" autoComplete="off" maxLength={4} value={pin} disabled={busy} onChange={e=>setPin(e.target.value.replace(/\D/g,""))} className="block w-full bg-[var(--pe-subtle)] p-3 rounded-lg"/>
      </label>}
      {!setup && <p className="my-3 text-sm">{turbo?"Turbo swaps immediately at the current quote. 0.5% tolerance, maximum fee 0.001 XLM.":quote?(seconds?"Quote expires in "+seconds+"s. Approval submits the swap.":"Quote expired."):own?"Review your quote before confirming.":"Swaps always require your Freighter signature."}</p>}
      <button className={primary} disabled={busy||(!setup&&!input.amount)||(needsPin && pin.length!==4)} onClick={()=>void run()}>
        {busy?(!own&&quote?"Check Freighter...":"Working..."):setup?"Enable USDC only":turbo?"Swap now with PayEven":quote&&seconds?(own?"Confirm swap":"Review in Freighter"):"Get quote"}</button>
      {quote && <button disabled={busy} className="min-h-11 w-full text-sm" onClick={()=>setQuote(undefined)}>Edit amount</button>}
    </>}
    </>}
  </dialog>,document.body);
}
