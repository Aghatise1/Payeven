"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {payfairApi,type BobAccount,type BobControl} from "../lib/api";

export function useBobAccount(id:string) {
  const sourceKey = "bob-payment-source-"+id;
  const [source,setSource] = useState<"PayEven"|"Freighter">("Freighter");
  useEffect(()=>{
    try { setSource(sessionStorage.getItem(sourceKey)==="PayEven" ? "PayEven" : "Freighter"); }
    catch { setSource("Freighter"); }
  },[sourceKey]);
  function chooseSource(value:typeof source) {
    setSource(value);
    try { sessionStorage.setItem(sourceKey,value); } catch { /* Use this tab only. */ }
  }
  const [data,setData] = useState<BobAccount>();
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const sequence = useRef(0);
  const refresh = useCallback(async()=>{
    const n = ++sequence.current;
    try {
      const current = await payfairApi.bobAccount(id);
      if (sequence.current===n) { setData(current); setError(""); }
      return current;
    } catch {
      if(sequence.current===n) { setData(undefined); setError("Cannot check Turbo. Refresh before sending."); }
    }
  },[id]);
  useEffect(()=>{
    setData(undefined);
    void refresh();
    const focus = ()=>void refresh();
    window.addEventListener("focus",focus);
    return ()=>{ sequence.current++; window.removeEventListener("focus",focus); };
  },[refresh]);
  async function change(command:BobControl) {
    if (busy) return;
    setBusy(true);
    setError("");
    sequence.current++;
    try {
      await payfairApi.bobControl(id,command);
      if(command.op==="stop") setData(old=>old && {...old,turbo:false});
      await refresh();
    } catch(e) { setError(e instanceof Error ? e.message : "Refresh your wallet."); }
    finally { setBusy(false); }
  }
  return {data,error,busy,refresh,change,source,chooseSource};
}

const primary="min-h-11 rounded-xl bg-[var(--pe-accent)] px-4 text-sm font-semibold text-[var(--pe-accent-ink)] disabled:opacity-50";

export function BobAccountPanel({account,chat=false}:{account:ReturnType<typeof useBobAccount>;chat?:boolean}) {
  const [setup,setSetup] = useState(false);
  const showTurbo = account.data?.turbo || setup;
  useEffect(()=>{ if(account.data?.turbo) setSetup(false); },[account.data?.turbo]);
  const option="min-h-11 flex-1 rounded-xl px-2 text-sm font-medium text-[var(--pe-muted)] aria-pressed:bg-[var(--pe-accent)] aria-pressed:text-[var(--pe-accent-ink)]";

  const {data,error,refresh,change,busy}=account;
  const [copied,setCopied]=useState(false);
  return <section className="min-w-0 space-y-3 text-sm text-[var(--pe-ink)]">
    {chat && <>
      <div role="group" aria-label="Choose mode" className="flex rounded-2xl bg-[var(--pe-subtle)] p-1">
        <button type="button" className={option} aria-pressed={!showTurbo} disabled={busy}
          onClick={()=>{ setSetup(false); if(data?.turbo) void change({op:"stop"}); }}>Ask first</button>
        <button type="button" className={option} aria-pressed={!!showTurbo} disabled={busy}
          onClick={()=>setSetup(!data?.turbo)}>Turbo</button>
      </div>
      {showTurbo ? <p role="status">{data?.turbo ? "Turbo is on. " : "Turbo is off until you enter your PIN. "}
        PayEven sends and swaps without another prompt. Timed project payments run when due, even with the chat closed. Freighter still requires a signature.</p> : <>
        <p>Review each payment before sending.</p>
        <div role="group" aria-label="Pay from" className="space-y-1">
          <p className="font-semibold">Pay from</p>
          {(["PayEven","Freighter"] as const).map(source=>
            <button type="button" key={source} aria-pressed={account.source===source}
              className="flex min-h-12 w-full items-center justify-between rounded-xl border border-[var(--pe-border)] px-3 aria-pressed:border-[var(--pe-accent)] aria-pressed:bg-[var(--pe-subtle)]"
              onClick={()=>account.chooseSource(source)}>
              {source==="PayEven"?"PayEven wallet":"Freighter"}
              {account.source===source && <span aria-hidden="true">&#10003;</span>}
            </button>)}
        </div>
        <p className="text-xs text-[var(--pe-muted)]">{account.source==="PayEven" ? "Confirm each transfer with your app PIN." : "Sign each transfer in your external wallet."}</p>
      </>}
    </>}
    {!data && !error && <p role="status">Checking wallet...</p>}
    {(!chat || showTurbo || account.source==="PayEven" || error) && <>
    <div className="flex items-center justify-between gap-2">
      <h3 className="font-semibold">PayEven wallet</h3>
      <button type="button" className="min-h-10 text-xs underline" disabled={busy} onClick={()=>void refresh()}>Refresh</button>
    </div>
    <p className="text-xs text-[var(--pe-muted)]">Testnet only. PayEven manages this wallet's key on the server. Use free test tokens only.</p>
    {data && !data.address && <>
      <p>Give Bob a separate balance for automatic Testnet payments. Creating the wallet keeps Turbo off.</p>
      <button type="button" className={primary} disabled={busy} onClick={()=>void change({op:"create"})}>Create PayEven wallet</button>
    </>}
    {data?.address && <>
      <div className="space-y-1 rounded-xl bg-[var(--pe-subtle)] p-3">
        <p className="text-lg font-semibold">{data.inactive ? "Awaiting funding" : data.balance ? data.balance+" XLM" : "Balance unavailable"}</p>
        {data.spendable && <p className="text-xs">{data.spendable} XLM spendable before fees</p>}
        <p className="break-all font-mono text-xs">{data.address}</p>
        <button type="button" className="min-h-10 underline" onClick={async()=>{
          try { await navigator.clipboard.writeText(data.address!); setCopied(true); } catch { setCopied(false); }
        }}>{copied ? "Copied" : "Copy address"}</button>
      </div>
      {data.inactive && <p><button type="button" disabled={busy} onClick={()=>void change({op:"fund"})} className={primary}>Get test XLM from Friendbot</button></p>}
      {!chat && data.turbo && <>
        <p>Turbo is on for this session. Direct XLM and USDC payments send immediately from this wallet.</p>
        <button type="button" className={primary} disabled={busy} onClick={()=>void change({op:"stop"})}>Stop Turbo / Ask first</button>
      </>}
      {chat && setup && !data.turbo && <form className="space-y-3" onSubmit={event=>{
        event.preventDefault();
        const form = event.currentTarget;
        const pin = String(new FormData(form).get("pin"));
        form.reset();
        if(data.revision) void change({op:"enable",pin,revision:data.revision});
      }}>
        <p>Bob can use your full spendable balance. Scheduled project payments can run while the app is closed. Stopping Turbo cancels scheduled payments. Swaps use a live quote with 0.5% tolerance and a maximum fee of 0.001 XLM. Choose Ask first to stop Turbo.</p>
        <label className="block">App PIN
          <input name="pin" autoComplete="off" required type="password" pattern="[0-9]{4}" inputMode="numeric" maxLength={4}
            className="mt-1 block w-full rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-3"/>
        </label>
        <button className={primary} disabled={busy || !data.revision}>Enable Turbo for this session</button>
      </form>}
      {data.history.length>0 && <details>
        <summary className="cursor-pointer py-2 font-medium">Recent activity</summary>
        {data.history.map(p=><div key={p.tx_hash} className="space-y-1 border-t border-[var(--pe-border)] py-3">
          <p>{p.destination.startsWith("Add ")?"":p.amount+((p.destination.startsWith("Swap USDC") || p.destination.endsWith("|USDC"))?" USDC":" XLM")} / {p.status}</p>
          <p className="break-all font-mono text-xs">{p.destination}</p>
          <p className="text-xs">{new Date(p.created_at).toLocaleString()}</p>
          <a className="underline" href={"https://stellar.expert/explorer/testnet/tx/"+p.tx_hash} target="_blank" rel="noreferrer">Check transaction</a>
        </div>)}
      </details>}
    </>}
    </>}
    {busy && <p role="status">Updating wallet...</p>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
