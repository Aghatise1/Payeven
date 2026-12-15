"use client";
import {useEffect,useRef,useState} from "react";
import {connect,connections,provider,solBalances,solWallets,type SolWallet} from "@/lib/connectedWallets";
import {useSolPayment} from "./SolPayment";

export function WalletConnections({id,onFreighter,canLink}:{id:string;onFreighter:()=>Promise<void>;canLink:boolean}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [revision,refresh]=useState(0);
  const [balances,setBalances]=useState<Awaited<ReturnType<typeof solBalances>>>([]);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const pay=useSolPayment();
  const accounts=connections(id);
  useEffect(()=>{
    let active=true;
    solBalances(id).then(rows=>{if(active)setBalances(rows)}).catch(()=>{if(active)setError("Balances unavailable")});
    return ()=>{active=false};
  },[id,revision]);
  async function link(name:SolWallet){
    setError("");setBusy(true);
    try{
      if(accounts.has(name)){
        await provider(name)?.disconnect?.();
        accounts.delete(name);
      }else await connect(id,name);
      refresh(n=>n+1);
      dialog.current?.close();
    }catch(e){setError(e instanceof Error?e.message:"Connection failed.")}
    finally{setBusy(false)}
  }
  const button="pe-press inline-flex min-h-11 items-center justify-center rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-4 text-sm font-medium disabled:opacity-50";
  return <>
    <button type="button" className={button} onClick={()=>{setError("");dialog.current?.showModal()}}>Connect wallet</button>
    {accounts.size>0&&<div className="w-full space-y-2 text-left text-sm">
      {[...accounts].map(([name,address])=>{
        const row=balances.find(b=>b.name===name&&b.address===address);
        return <div key={name} className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--pe-border)] pt-3">
          <div><strong>{name} · Devnet</strong><p className="font-mono text-xs">{address.slice(0,5)}…{address.slice(-4)} · {!row?"Checking…":row.amount===null?"Unavailable":row.amount+" SOL"}</p></div>
          <button className={button} onClick={()=>pay({wallet:name})}>Send</button>
        </div>
      })}
      <button className="min-h-11 underline" onClick={()=>refresh(n=>n+1)}>Refresh balances</button>
    </div>}
    <dialog ref={dialog} aria-label="Connect wallet" className="m-auto w-[min(90vw,24rem)] rounded-3xl border border-[var(--pe-border-strong)] bg-[var(--pe-card-solid)] p-5 text-left text-[var(--pe-ink)] backdrop:bg-black/60">
      <div className="flex items-center justify-between"><h2 className="text-lg font-semibold">Connect wallet</h2><button onClick={()=>dialog.current?.close()} className="min-h-11 px-2">Close</button></div>
      <div className="grid gap-2">{solWallets.map(name=><button key={name} type="button" disabled={busy} className={button} onClick={()=>void link(name)}>{accounts.has(name)?"Disconnect ":""}{name} · Solana</button>)}
      {canLink&&<button type="button" className={button} disabled={busy} onClick={()=>{dialog.current?.close();void onFreighter()}}>Freighter · Stellar</button>}</div>
      {error&&<p role="alert" className="mt-3 text-sm">{error}</p>}
    </dialog>
  </>
}
