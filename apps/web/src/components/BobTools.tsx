"use client";
import { Plus } from "@phosphor-icons/react";
import {useRef} from "react";

export const bobTools = [
  ["Create a project", "Create a project called Wedding Shoot."],
  ["Draft crew payouts", "Draft 50 XLM each for Alex, Sam and Chris. Do not send."],
  ["Revise a split", "Actually change Chris to 75."],
  ["Check the total", "How much is that altogether?"],
  ["Check the balance", "How much will I have left?"],
  ["Bob Memory", "Show Bob memory"],
] as const;

export function BobTools({choose}:{choose:(question:string)=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  return <>
    <button type="button" aria-label="Bob tools" title="Bob tools" aria-haspopup="dialog"
      className="pe-press grid size-11 shrink-0 place-items-center rounded-full hover:bg-[var(--pe-subtle)]"
      onClick={()=>ref.current?.showModal()}><Plus size={20} weight="bold" /></button>
    <dialog ref={ref} aria-label="Bob tools" className="m-auto w-[min(90vw,23rem)] rounded-2xl border border-[var(--pe-border)] bg-[var(--pe-card-solid)] p-5 text-[var(--pe-ink)] backdrop:bg-black/60">
      <div className="flex items-center justify-between"><h2 className="font-semibold">Bob tools</h2><button type="button" className="min-h-11 px-2 text-sm" onClick={()=>ref.current?.close()}>Close</button></div>
      {bobTools.map(([label,q])=><button type="button" key={label} className="block min-h-12 w-full border-t border-[var(--pe-border)] text-left text-sm hover:text-[var(--pe-accent)]" onClick={()=>{ref.current?.close();choose(q)}}>{label}</button>)}
    </dialog>
  </>
}
