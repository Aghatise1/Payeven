"use client";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { payfairApi, saveAuthToken } from "../lib/api";

export function PinReset({label}:{label:string}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open,setOpen]=useState(false);
  const [sent,setSent]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  async function request() {
    setBusy(true);
    setError("");
    try { await payfairApi.requestPinCode(); setSent(true); }
    catch(e) { setError(e instanceof Error ? e.message : "Unable to send your code."); }
    finally { setBusy(false); }
  }
  return <>
    <button type="button" className="min-h-11 text-sm font-medium underline underline-offset-4"
      onClick={()=>{setError("");setSent(false);setOpen(true);}}> {label}</button>
    {open && createPortal(<dialog ref={node=>{dialog.current=node;if(node && !node.open) node.showModal();}}
      aria-label="Reset app PIN" onClose={()=>setOpen(false)} onCancel={e=>{if(busy)e.preventDefault();}}
      className="m-auto max-h-[90dvh] w-[min(23rem,92vw)] space-y-4 overflow-y-auto rounded-2xl bg-[var(--pe-card-solid)] p-5 text-sm text-[var(--pe-ink)] backdrop:bg-black/60">
      <h2 className="text-lg font-semibold">Reset app PIN</h2>
      <p>{sent?"Enter the code sent to your verified email. It expires in 10 minutes.":"We will send a code to your verified email."} Changing your PIN stops XLM Turbo and signs you out on all devices.</p>
      {sent && <form className="space-y-3" onSubmit={async e=>{
        e.preventDefault(); e.stopPropagation();
        const form=new FormData(e.currentTarget);
        const pin=String(form.get("pin"));
        if(pin!==form.get("repeat")) return setError("The PINs do not match.");
        setBusy(true);
        try {
          await payfairApi.resetPin(String(form.get("code")),pin);
          saveAuthToken(null);
          window.location.replace("/login");
        } catch(e) { setError(e instanceof Error?e.message:"Could not update PIN."); }
        finally { setBusy(false); }
      }}>
        {["code","pin","repeat"].map((name,i)=><label className="block" key={name}>
          {["Email code","New PIN","Repeat PIN"][i]}
          <input name={name} required inputMode="numeric" autoComplete={i?"new-password":"one-time-code"}
            type={i?"password":"text"} pattern={i?"[0-9]{4}":"[0-9]{6}"} maxLength={i?4:6}
            className="mt-1 w-full rounded-xl bg-[var(--pe-subtle)] p-3"/>
        </label>)}
        <button disabled={busy} className="min-h-11 w-full rounded-xl bg-[var(--pe-invert-bg)] text-[var(--pe-invert-ink)]">Change PIN and sign out</button>
      </form>}
      {error && <p role="alert">{error}</p>}
      <div className="flex justify-between gap-2">
        <button type="button" disabled={busy} onClick={()=>dialog.current?.close()}>Cancel</button>
        <button type="button" disabled={busy} className="min-h-11 font-semibold" onClick={request}>{sent?"Resend code":"Send email code"}</button>
      </div>
    </dialog>,document.body)}
  </>;
}
