"use client";
import {useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {payfairApi,type BobAccount} from "../lib/api";
import {freighterSwapAccount} from "../lib/freighter";
import {issuer,units,quoteSwap,submitSwap,type SwapInput,type SwapQuote} from "../lib/stellarSwap";

type WalletName="Freighter"|"PayEven";
type Props={
  id:string;address:string;native?:BobAccount;start:WalletName;initial:SwapInput;close:()=>void;
  setupOnly?:boolean;inline?:boolean;refresh?:()=>Promise<BobAccount|undefined>;onReceipt?:(text:string)=>void;
};
export function StellarSwap(props:Props){
  // The current mode selection wins over any choice made in an earlier chat.
  const [override,setOverride]=useState<WalletName>();
  const wallet=props.setupOnly?"PayEven":override??props.start;
  const enabled=props.native?.assets?.some(a=>a.code==="USDC" && a.issuer===issuer);
  const change=(next:WalletName)=>setOverride(next);
  return <SwapReview key={wallet+props.address+(props.native?.revision??"")+String(enabled)} {...props} start={wallet} change={change}/>;
}

function SwapReview({id,address:external,native,start:wallet,initial,close,inline,change,refresh,onReceipt,setupOnly}:Props & {change:(next:WalletName)=>void}){
  const [pin,setPin]=useState("");
  const [receipt,setReceipt]=useState("");
  const own=wallet==="PayEven";
  const [connected,setConnected]=useState<string>();
  const address=own?native?.address??"":connected??"";
  const setup=own && !!native?.balance && !native.assets?.some(a=>a.code==="USDC" && a.issuer===issuer);
  const turbo=own && native?.turbo;
  const running=useRef(false);
  const ref=useRef<HTMLDialogElement>(null);
  const card=useRef<HTMLElement>(null);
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
  useEffect(()=>{
    if(!inline)return;
    const frame=requestAnimationFrame(()=>card.current?.scrollIntoView({block:"nearest",behavior:"instant"}));
    return ()=>cancelAnimationFrame(frame);
  },[inline,quote,result,error]);
  async function available(address:string){
    const [{snapshot},{projects}]=await Promise.all([payfairApi.getStellarAccountSnapshot(id,address),payfairApi.listProjects(id)]);
    if(!snapshot)throw Error("Check your Testnet account first.");
    // Conservatively retain all outstanding budgets, even if a payout is in review.
    return projects.reduce((left,p)=>{
      const held=BigInt(p.allocatedStroops)-BigInt(p.committedStroops);
      return p.id!=="direct_"+id && held>0n?left-held:left;
    },BigInt(snapshot.spendableStroops));
  }
  const unavailable=own && !native?.spendable;
  async function price(interactive=true){
    if(setup || unavailable || running.current)return;
    running.current=true;
    setBusy(true);setError("");
    try{
      // Access and pricing never request a signature. Bind both balance and XDR
      // to the same live account, even if the project wallet was connected earlier.
      if(!own)setConnected(undefined);
      const source=own?native?.address:await freighterSwapAccount(interactive);
      if(!source)return;
      if(!own)setConnected(source);
      const availableUnits=own?units(native!.spendable!.replaceAll(",","")):await available(source);
      const priced=await quoteSwap(source,input,availableUnits);
      setQuote(priced);
    }catch(e){setError(e instanceof Error?e.message:"Quote unavailable.");}
    finally{setBusy(false);running.current=false;}
  }
  // Opening a conversation or switching wallets can only fetch a quote.
  useEffect(()=>{if(inline && initial.amount)void price(false);},[]);
  async function run(){
    if(running.current)return;
    if(!setup && (!quote || Date.now()>=quote.expires*1000)){
      setQuote(undefined);
      await price();return;
    }
    running.current=true;setBusy(true);setError("");
    try{
      let status:string,hash:string;
      if(own){
        if(!native?.address || !native.revision || !native.spendable)throw Error("Refresh your PayEven wallet.");
        const payment=await payfairApi.bobExchange(id,native.revision,
          setup?{op:"trustUSDC",pin}:native.turbo?{op:"swap",...input,minimum:quote!.minimum}:{op:"reviewSwap",pin,...input,minimum:quote!.minimum});
        status=payment.status;hash=payment.tx_hash;
      }else{
        status=await submitSwap(quote!);hash=quote!.hash;
      }
      setReceipt(hash);setResult(status);
      onReceipt?.((setup?"USDC setup":input.amount+" "+input.from+" to "+to+" swap")+" on "+wallet+" Testnet: "+status+". Transaction: "+hash);
      if(setup && status==="confirmed" && refresh)await refresh();
    }catch(e){setQuote(undefined);if(!own)setConnected(undefined);setError(e instanceof Error?e.message:"Check wallet history before retrying.");}
    finally{running.current=false;setBusy(false);setPin("");}
  }
  const needsPin=setup || (own && !turbo && !!quote && seconds>0);
  const hash=receipt||quote?.hash;
  const primary="min-h-12 w-full rounded-xl bg-[var(--pe-accent)] font-semibold text-[var(--pe-accent-ink)] disabled:opacity-60";
  const contents=<>
    <div className="flex items-center justify-between gap-2">
      <h2 className="text-sm font-semibold">{wallet}{turbo?" Turbo":""} &middot; Testnet</h2>
      <button className="min-h-11" disabled={busy} onClick={close}>{result?"Done":"Cancel"}</button>
    </div>
    {inline && !setupOnly && !result && (own || native?.address) && <button className="mb-2 text-xs underline" disabled={busy}
      onClick={()=>change(own?"Freighter":"PayEven")}>Use {own?"Freighter":"PayEven"}</button>}
    {!own && <p className="mb-2 text-xs" role="status">
      {connected ? <>Freighter account <strong>{connected.slice(0,6)}...{connected.slice(-6)}</strong>
        {external && connected!==external && <span className="block">This differs from your saved project wallet. Check the address before signing.</span>}</>
        : busy?"Checking your Freighter account...":"Connect Freighter for a quote. You approve the swap separately."}
    </p>}
    {unavailable?<p className="py-3">Check your PayEven wallet balance before swapping.</p>:<>
    {quote?<div className="py-2">
      <p className="text-sm">{input.amount} {input.from} &rarr; estimated</p>
      <strong className="break-words text-2xl">{quote.expected} {to}</strong>
    </div>:null}
    {setup?(!result && <p>Enable USDC on PayEven first. This adds a trustline, reserves additional XLM and costs up to 0.001 XLM. It does not swap funds. Enter the swap command again after setup.</p>):!quote && <div className="rounded-2xl bg-[var(--pe-subtle)] p-4">
      <label className="text-sm">You pay in {input.from}
        <input inputMode="decimal" disabled={busy||!!quote||!!result} className="block w-full bg-transparent py-2 text-2xl font-semibold" value={input.amount}
          onChange={e=>{setInput({...input,amount:e.target.value});setError("");}} placeholder="0.00"/></label>
      {!quote && !result && <button disabled={busy} className="min-h-11 text-sm underline" onClick={()=>{setInput({amount:"",from:to});setError("");}}>Reverse pair</button>}
      <p>Receive {to}</p>
    </div>}
    <details className="my-2 text-xs text-[var(--pe-muted)]">
      <summary className="cursor-pointer">{quote?"Minimum "+quote.minimum+" "+to+" / fee up to 0.001 XLM":"Wallet and USDC issuer"}</summary>
      {quote && <p>Route {[input.from,...quote.route,to].join(" > ")} &middot; 0.5% tolerance</p>}
      {address && <p className="break-all py-2">Account {address}</p>}<p className="break-all">USDC issuer {issuer}</p>
    </details>
    {error && <p className="my-3 text-sm" role="alert">{error}</p>}
    {result && hash?<div role="status">
      <p>{result==="confirmed"?(setup?"USDC enabled. No swap made.":"Swap confirmed on Stellar Testnet."):result==="failed"?"Transaction failed. A network fee may apply.":"Confirmation unknown. Check this hash before trying again."}</p>
      <a className="block break-all py-3 underline" target="_blank" rel="noreferrer" href={"https://stellar.expert/explorer/testnet/tx/"+hash}>{hash}</a>
    </div>:<>
      {needsPin && <label className="block py-3">App PIN
        <input type="password" inputMode="numeric" autoComplete="off" maxLength={4} value={pin} disabled={busy} onChange={e=>setPin(e.target.value.replace(/\D/g,""))} className="block w-full bg-[var(--pe-subtle)] p-3 rounded-lg"/>
      </label>}
      {!setup && quote && <p className="my-3 text-xs">{seconds?"Valid for "+seconds+"s. "+(own?"":"Signing submits the swap."):"Quote expired."}</p>}
      <button className={primary} disabled={busy||(!setup&&!input.amount)||(needsPin && pin.length!==4)} onClick={()=>void run()}>
        {busy?(!own&&quote?"Check Freighter...":quote||setup?"Processing...":"Getting quote..."):setup?"Enable USDC only":quote&&seconds?(own?"Confirm swap":"Review in Freighter"):!own && !connected?"Connect Freighter & get quote":"Get quote"}</button>
      {quote && <button disabled={busy} className="min-h-11 w-full text-sm" onClick={()=>setQuote(undefined)}>Edit amount</button>}
    </>}
    </>}
  </>;
  if(inline)return <section ref={card} aria-label="Swap tokens" className="scroll-mb-32 md:scroll-mb-3 w-full rounded-2xl border border-[var(--pe-border)] bg-[var(--pe-card-solid)] px-4 py-2 text-sm text-[var(--pe-ink)]">{contents}</section>;
  return createPortal(<dialog ref={ref} aria-label="Swap tokens" onCancel={e=>{if(busy)e.preventDefault();}} onClose={close}
    className="m-auto w-[min(92vw,26rem)] max-h-[90dvh] overflow-y-auto rounded-3xl bg-[var(--pe-card-solid)] text-[var(--pe-ink)] p-5 shadow-xl backdrop:bg-black/60">{contents}</dialog>,document.body);
}
