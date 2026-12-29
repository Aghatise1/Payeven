"use client";
import {StellarSwap} from "./StellarSwap";
import {type ReactNode,useEffect,useState} from "react";
import {ArrowClockwise, Copy, Check, CaretDown, ArrowDownLeft} from "@phosphor-icons/react";
import type {ProjectRecord,WalletReserveSnapshot} from "@payfair/shared";
import {type BobAccount,payfairApi} from "../lib/api";
import {useBobAccount} from "./BobAccountPanel";
import {StellarAllowanceButton} from "./StellarAllowance";
import styles from "./WalletPortfolio.module.css";

function quantity(value:string) {
  const [whole,part]=value.replaceAll(",","").split(".");
  const decimals=part?.replace(/0+$/,"");
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g,",")+(decimals?"."+decimals:"");
}

export function WalletPortfolio({id,external,projects,connect,busy,managed,create,renderOverview,chat}:{
  renderOverview?:(wallet:BobAccount|undefined,panel:ReactNode)=>ReactNode;
  chat:()=>void;
  create:()=>void;id:string;external:string;projects:()=>void;connect:()=>Promise<void>;busy:boolean;managed:boolean;
}) {
  const overview=!!renderOverview;
  const [swap,setSwap]=useState(false);
  const account=useBobAccount(id);
  const [refresh,setRefresh]=useState(0);
  const [budgets,setBudgets]=useState<ProjectRecord[]|null>();
  useEffect(()=>{
    if(!overview)return;
    let live=true;
    payfairApi.listProjects(id).then(({projects})=>{
      if(live)setBudgets(projects.filter(p=>p.id!=="direct_"+id));
    }).catch(()=>{if(live)setBudgets(null);});
    return ()=>{live=false;};
  },[overview,id,refresh]);
  const [project,setProject]=useState(false);
  const [snap,setSnap]=useState<WalletReserveSnapshot|null>();

  const [loading,setLoading]=useState(false);
  const [receive,setReceive]=useState(false);
  const [copied,setCopied]=useState(false);
  const [error,setError]=useState("");
  const data=account.data;
  const address=project?external:data?.address;
  const balance=project?snap?.totalXlm:data?.balance;
  const spendable=project?snap?.spendableXlm:data?.spendable;
  const reserve=project?snap?.reserveXlm:data?.reserve;
  const assets=project?snap?.assets:data?.assets;
  useEffect(()=>{
    if(!project || !external)return;
    let active=true;
    setLoading(true);
    payfairApi.getStellarAccountSnapshot(id,external).then(({snapshot})=>{
      if(active)setSnap(snapshot);
    }).catch(()=>{if(active)setSnap(null);}).finally(()=>{if(active)setLoading(false);});
    return ()=>{active=false;};
  },[id,external,project,refresh]);
  const empty=project?!external:data?.address===null;
  const rows=balance?[{code:"XLM",issuer:"",balance},...(assets??[])]:[];
  const panel = <section className={overview?styles.overview:styles.wallet}>
    {swap && <StellarSwap id={id} address={external} native={project?undefined:data} start={project?"Freighter":"PayEven"} initial={{amount:"",from:"XLM"}} close={()=>{setSwap(false);if(project)setRefresh(n=>n+1);else void account.refresh();}}/>}
    {!overview && <div className={styles.heading}>
      <h2>Wallet</h2><span>Stellar Testnet</span>
    </div>}
    {!overview && <div className={styles.switcher} role="group" aria-label="View wallet">
      {["PayEven wallet",managed&&external?"Project wallet":"Freighter"].map((name,i)=>
        <button key={name} aria-pressed={project===!!i} onClick={()=>{
          setProject(!!i);setReceive(false);setCopied(false);setError("");setLoading(false);
        }}>{name}</button>)}
    </div>}
    <div className="min-w-0 space-y-3">
    {empty?<div className={styles.empty}>
      <h3>{project?"Connect Freighter":"Create a PayEven wallet"}</h3>
      <p>{project?"Review and sign project payouts in your external Testnet wallet.":"Use a separate Testnet balance for Bob. PayEven manages the key on the server. Turbo starts off."}</p>
      <button className={styles.primary} disabled={busy||account.busy} onClick={()=>project?void connect():void account.change({op:"create"})}>{project?"Connect Freighter":"Create wallet"}</button>
      {project && <button className="ml-3 min-h-11 underline" disabled={busy} onClick={create}>Create a test wallet</button>}
    </div>:<>
      <div className={styles.hero}>
        <svg aria-hidden="true" viewBox="0 0 420 240" preserveAspectRatio="xMaxYMid slice">
          {Array.from({length:27},(_,i)=><ellipse key={i} cx={310+i*4} cy={180-i*3} rx={160+i*3} ry={49+i*2} transform={"rotate(-43 340 140)"} stroke="currentColor" strokeWidth=".85" fill="none"/>)}
        </svg>
        <div className={styles.line}>
          <span>{overview?"PayEven wallet":"Total XLM balance"}</span>
          <button aria-label="Refresh balance" disabled={loading||account.busy} onClick={async()=>{
            setRefresh(n=>n+1);if(!project){setLoading(true);await account.refresh();setLoading(false);}
          }}><ArrowClockwise size={20} className={loading?styles.spin:""}/></button>
        </div>
        <div role="status" className={styles.amount}>
          {balance?<>{quantity(balance)} <small>XLM</small></>:<small>{!project && data?.inactive?"Awaiting funding":loading || (!project && !data && !account.error) || (project && snap===undefined)?"Checking balance...":"Balance unavailable"}</small>}
        </div>
        {spendable && <p>{spendable} available before fees &nbsp; &middot; &nbsp; {reserve} reserved</p>}
        {address && <div className={styles.actions}>
          <button onClick={chat}>Ask Bob</button>
          <button onClick={()=>setReceive(!receive)} aria-expanded={receive}><ArrowDownLeft size={17}/>Receive</button>
          {((project && !managed)||(!project && data?.balance)) && <button onClick={()=>setSwap(true)}>Swap</button>}
          <button title={address} aria-label={copied?"Copied":"Copy address"} onClick={async()=>{
            try {await navigator.clipboard.writeText(address);setCopied(true);}
            catch {setReceive(true);setError("Select the address below to copy it.");}
          }}>{copied?<Check size={16}/>:<Copy size={16}/>}{copied?"Copied":address.slice(0,5)+"..."+address.slice(-5)}</button>
        </div>}
      </div>
      {receive && <div className={styles.detail}><b>Receive on Stellar Testnet</b><p className="select-all break-all font-mono">{address}</p>Only send test assets this account can receive.</div>}
      {!project && data?.inactive && <button className={styles.primary} disabled={account.busy} onClick={()=>void account.change({op:"fund"})}>Get test XLM from Friendbot</button>}
      {!overview && rows.length>0 && <div className={styles.list}>
        <div className={styles.line}><h3>Tokens</h3><span>Balance</span></div>
        {rows.map(({code,issuer,balance:units})=><div className={styles.token} key={code+"-"+issuer}>
          <span className={styles.coin} aria-hidden="true">{issuer?code.slice(0,2):<svg viewBox="0 0 32 32" width="28"><circle cx="16" cy="16" r="10" fill="none" stroke="currentColor" strokeWidth="2"/><path d="M2 20L29 7M3 25L30 12" stroke="#151519" strokeWidth="5"/><path d="M2 20L29 7M3 25L30 12" stroke="white" strokeWidth="2"/></svg>}</span>
          <div><b>{code}</b>{issuer?<details><summary>Issuer {issuer.slice(0,4)}...{issuer.slice(-4)}</summary><span className="select-all">{issuer}</span></details>:<p>Stellar Lumens</p>}</div>
          <strong>{quantity(units)}</strong>
        </div>)}
        <p className={styles.note}>Test balances only. Token amounts are shown in their own units.</p>
      </div>}
      {!overview && (project?<div className="flex flex-wrap gap-3"><button className={styles.primary} onClick={projects}>Open projects</button><StellarAllowanceButton/></div>:<>
        {data?.turbo && <button className={styles.primary} disabled={account.busy} onClick={()=>void account.change({op:"stop"})}>Stop Turbo</button>}
        {!!data?.history.length && <details className={styles.detail}><summary>Recent PayEven activity <CaretDown/></summary>
          {data.history.map(p=><div key={p.tx_hash} className="mt-3 border-t border-[var(--pe-border)] py-3"><b>{p.destination.startsWith("Add ")?"":quantity(p.amount)+((p.destination.startsWith("Swap USDC") || p.destination.endsWith("|USDC"))?" USDC":" XLM")} &middot; {p.status}</b><p className="break-all">{p.destination}</p>
            {new Date(p.created_at).toLocaleString()} &middot; <a className="underline" href={"https://stellar.expert/explorer/testnet/tx/"+p.tx_hash} target="_blank" rel="noreferrer">Check transaction</a></div>)}
        </details>}
      </>)}
    </>}
    {(error || !project && account.error) && <p role="alert">{error||account.error}</p>}
    </div>
    {overview && <div className={styles.list}>
      <div className={styles.line}><h3>Projects</h3><button className="min-w-fit px-2 underline" onClick={projects}>View all</button></div>
      <p className={styles.note}>Track client payments, crew shares and what you keep for each job.</p>
      {budgets===null?<p>Project budgets unavailable.</p>:!budgets?<p>Checking projects...</p>:!budgets.length?<p className={styles.note}>No projects yet.</p>:
        budgets.slice(0,3).map(p=><div key={p.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--pe-border)] py-3">
          <b className="break-all">{p.name}</b><span>{quantity(p.availableXlm)} XLM available</span>
        </div>)}
    </div>}

  </section>;
  return renderOverview ? renderOverview(data,panel) : panel;
}
