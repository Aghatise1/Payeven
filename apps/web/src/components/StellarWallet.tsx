"use client";

import { useEffect, useState } from "react";
import type { WalletReserveSnapshot } from "@payfair/shared";
import { payfairApi } from "@/lib/api";
import { StellarAllowanceButton } from "./StellarAllowance";

interface Props {
  compact?: boolean;
  vaultId: string;
  address: string;
  busy: boolean;
  connect: () => Promise<void>;
  create: () => Promise<void>;
  projects: () => void;
}

export function StellarWallet({ compact, vaultId, address, busy, connect, create, projects }: Props) {
  const [balance, setBalance] = useState<WalletReserveSnapshot | null>(null);
  const [status, setStatus] = useState("");
  const [revision, setRevision] = useState(0);
  const [copy, setCopy] = useState("Copy address");
  useEffect(() => {
    if (!address) return;
    let active = true;
    setBalance(null);
    setStatus("Checking Stellar Testnet…");
    payfairApi.getStellarAccountSnapshot(vaultId, address).then(({ snapshot }) => {
      if (!active) return;
      setBalance(snapshot);
      setStatus(snapshot ? "" : "Balance unavailable. Check that your account is funded on Testnet.");
    }).catch(() => {
      if (active) setStatus("Could not check this Testnet account. Please refresh.");
    });
    return () => { active = false; };
  }, [address, vaultId, revision]);

  const button = "pe-press min-h-11 rounded-xl border border-[var(--pe-border-strong)] px-4 text-sm font-semibold disabled:opacity-50";
  const primary = button + " bg-[var(--pe-accent)] text-[var(--pe-accent-ink)]";
  return (
    <section className="pe-glass-panel w-full space-y-5 rounded-2xl p-5 sm:p-8">
      <div>
        <p className="font-mono text-xs uppercase tracking-wider text-[var(--pe-muted)]">Stellar Testnet · Test funds only</p>
        <h2 className="mt-2 text-2xl font-semibold">{address ? "Project wallet" : "Choose a Stellar wallet"}</h2>
      </div>
      {address ? <>
        {!compact && <p className="select-all break-all rounded-xl bg-[var(--pe-subtle)] p-3 font-mono text-sm">{address}</p>}
        <div role="status" className="break-words text-sm">
          {status}
          {balance && <dl className="grid gap-4 sm:grid-cols-3">
            {[["Balance", balance.totalXlm], ["Reserve", balance.reserveXlm], ["Spendable", balance.spendableXlm]].map(([label, value]) =>
              <div key={label}><dt className="text-[var(--pe-muted)]">{label}</dt><dd className="break-words font-mono text-lg font-semibold">{value} XLM</dd></div>)}
            {balance.assets?.map(asset => (
              <div key={asset.code + asset.issuer} className="col-span-full flex flex-wrap items-center justify-between gap-2 border-t border-[var(--pe-border)] pt-4">
                <dt><strong>{asset.code}</strong>
                  <details className="max-w-56 break-all text-xs text-[var(--pe-muted)]">
                    <summary className="cursor-pointer py-1">Issuer {asset.issuer.slice(0,5)}…{asset.issuer.slice(-5)}</summary>
                    {asset.issuer}
                  </details>
                </dt>
                <dd className="break-all font-mono text-lg font-semibold">{asset.balance} {asset.code}</dd>
              </div>
            ))}
          </dl>}
        </div>
        <div className="flex flex-wrap gap-2">
          <button className={button} onClick={async () => {
            try { await navigator.clipboard.writeText(address); setCopy("Copied"); }
            catch { setCopy("Select the address to copy"); }
          }}>{copy}</button>
          <button className={button} onClick={() => setRevision(r => r + 1)}>Refresh balance</button>
        </div>
        {!compact && <>
        <p className="text-sm">Use the invoice reference when receiving client payments. Review crew payouts in Projects and sign with the matching Freighter account.</p>
        <button className={primary} onClick={projects}>Open projects</button>
        <StellarAllowanceButton />
        </>}
      </> : <>
        <p className="text-sm">Connect Freighter to receive client payments and sign crew payouts. Select Stellar Testnet in the extension first.</p>
        <button disabled={busy} className={primary} onClick={connect}>Connect Freighter</button>
        <details className="text-sm">
          <summary className="cursor-pointer py-3">Create a separate test wallet</summary>
          <p className="mb-3">This creates a PayEven wallet for testing. It cannot sign through Freighter. Use Freighter above for the crew payout walkthrough.</p>
          <button disabled={busy} className={button} onClick={create}>Create test wallet</button>
        </details>
      </>}
    </section>
  );
}
