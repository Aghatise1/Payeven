"use client";
import {useRef} from "react";

export const bobTools = [
  ["Subscription DNA", "Show Subscription DNA"],
  ["Financial Autopilot", "Show Autopilot"],
  ["Emergency Mode", "Emergency mode"],
  ["Bob Memory", "Show Bob memory"],
  ["Financial Time Machine", "Financial Time Machine"],
  ["Weekly Bob Report", "Weekly report"],
  ["Connected wallets", "Show my connected wallets"],
] as const;

export function BobTools({choose}:{choose:(question:string)=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  return <>
    <button type="button" aria-haspopup="dialog" className="pe-press min-h-11 shrink-0 px-2 text-xs font-semibold text-[var(--pe-accent)]" onClick={()=>ref.current?.showModal()}>Bob tools</button>
    <dialog ref={ref} aria-label="Bob tools" className="m-auto w-[min(90vw,23rem)] rounded-2xl border border-[var(--pe-border)] bg-[var(--pe-card-solid)] p-5 text-[var(--pe-ink)] backdrop:bg-black/60">
      <div className="flex items-center justify-between"><h2 className="font-semibold">Bob tools</h2><button className="min-h-11 px-2 text-sm" onClick={()=>ref.current?.close()}>Close</button></div>
      {bobTools.map(([label,q])=><button type="button" key={label} className="block min-h-12 w-full border-t border-[var(--pe-border)] text-left text-sm hover:text-[var(--pe-accent)]" onClick={()=>{ref.current?.close();choose(q)}}>{label}</button>)}
    </dialog>
  </>
}
