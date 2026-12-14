"use client";

import {describeRate,useNairaRate} from "../lib/useNairaRate";
import { preparePayment, useSolPayment } from "./SolPayment";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowClockwise,
  ArrowDownLeft,
  ArrowLeft,
  ArrowSquareOut,
  ArrowUpRight,
  Check,
  Copy,
  Drop,
  MagnifyingGlass,
  PlugsConnected,
  Plus,
  Wallet,
  X,
} from "@phosphor-icons/react";
import {
  type ChainWalletAccount,
  type DashboardSnapshot,
  type MultiWalletPortfolio,
  type WalletChainId,
} from "@payfair/shared";
import { payfairApi } from "../lib/api";

interface WalletHubProps {
  onFunded: (snapshot: DashboardSnapshot) => void;
  askBob: () => void;
  snapshot: DashboardSnapshot;
  busy: boolean;
  onConnectFreighter: () => Promise<void>;
  onRefreshSnapshot: () => Promise<void>;
  initialPortfolio: MultiWalletPortfolio | null;
  onPortfolioChange: (data: MultiWalletPortfolio) => void;
  onNotify: (msg: string) => void;
}

const CHAIN_META: Record<
  WalletChainId,
  { bg: string; ring: string; label: string }
> = {
  stellar: { bg: "#141418", ring: "#E4E4EA", label: "Stellar" },
  ethereum: { bg: "#627EEA", ring: "#8EA4FF", label: "Ethereum" },
  base: { bg: "#0052FF", ring: "#4C8AFF", label: "Base" },
  polygon: { bg: "#8247E5", ring: "#A778FF", label: "Polygon" },
  solana: {
    bg: "linear-gradient(135deg, #9945FF 0%, #14F195 100%)",
    ring: "#9945FF",
    label: "Solana",
  },
  ton: { bg: "#0098EA", ring: "#45B9FF", label: "TON" },
  sui: { bg: "#4DA2FF", ring: "#7DBCFF", label: "Sui" },
};

function ChainLogo({
  chainId,
  size = 36,
}: {
  chainId: WalletChainId;
  size?: number;
}) {
  const meta = CHAIN_META[chainId];
  const iconSize = Math.round(size * 0.56);

  return (
    <span
      style={{
        width: size,
        height: size,
        background: meta.bg,
        boxShadow: `inset 0 0 0 1px ${meta.ring}44`,
      }}
      className="inline-flex shrink-0 items-center justify-center rounded-full text-white shadow-sm"
      aria-hidden="true"
    >
      {chainId === "stellar" && (
        <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none">
          <circle cx="12" cy="12" r="5.2" stroke="currentColor" strokeWidth="1.9" />
          <path d="M3 16.5L21 7.5M3 12.8L21 3.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      )}
      {chainId === "ethereum" && (
        <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="currentColor">
          <path d="M12 2.5L6.2 12.1L12 15.5L17.8 12.1L12 2.5Z" opacity="0.95" />
          <path d="M12 16.9L6.2 13.5L12 21.5L17.8 13.5L12 16.9Z" opacity="0.75" />
        </svg>
      )}
      {chainId === "base" && (
        <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none">
          <circle cx="12" cy="12" r="8" fill="currentColor" />
          <rect x="4" y="10.7" width="8.5" height="2.6" fill="#0052FF" />
        </svg>
      )}
      {chainId === "polygon" && (
        <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none">
          <path
            d="M16.2 8.2L19.5 10.1V13.9L16.2 15.8L12.9 13.9V10.1L9.6 8.2L6.3 10.1V13.9L9.6 15.8"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
      {chainId === "solana" && (
        <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="currentColor">
          <path d="M6 7.5h11.5l1.5-2H7.5L6 7.5Zm12 3.5H6.5L5 13h11.5L18 11Zm-12 5.5h11.5l1.5-2H7.5L6 16.5Z" />
        </svg>
      )}
      {chainId === "ton" && (
        <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none">
          <path
            d="M5.5 7.2C5 6.3 5.6 5.2 6.7 5.2H17.3C18.4 5.2 19 6.3 18.5 7.2L12.8 18.4C12.4 19.1 11.6 19.1 11.2 18.4L5.5 7.2Z"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path d="M12 5.5V18.5" stroke="currentColor" strokeWidth="1.8" />
        </svg>
      )}
      {chainId === "sui" && (
        <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none">
          <path
            d="M12 3.5C12 3.5 6.5 9.8 6.5 14C6.5 17.2 8.9 19.8 12 19.8C15.1 19.8 17.5 17.2 17.5 14C17.5 9.8 12 3.5 12 3.5Z"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d="M9.4 13.8C10.5 12.8 13.5 15.2 14.8 13.8"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      )}
    </span>
  );
}

function shortAddress(addr: string): string {
  if (!addr) return "Not created";
  if (addr.length <= 16) return addr;
  return `${addr.slice(0, 7)}…${addr.slice(-5)}`;
}


const ngn = (value:number) => value.toLocaleString("en-NG",{style:"currency",currency:"NGN"});
const quantity = (value:number) => value.toLocaleString("en-US",{maximumSignificantDigits:10});

export function WalletHub(props:WalletHubProps) {
  const { snapshot, onFunded, askBob } = props;
  const assets = snapshot.simulatedAssets ?? [];
  const [simulation, setSimulation] = useState(assets.length > 0);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const openPayment = useSolPayment();
  const cash = snapshot.vault.mainBalanceNgn;
  const fx = useNairaRate(simulation);
  const history = [...(snapshot.simulatedHistory ?? snapshot.transactions.filter(t=>t.kind==="BOB_WALLET_SIMULATION")),
    ...snapshot.transactions.filter(t=>t.kind==="VAULT_FUND")].sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));
  async function fund(amount:number){
    if(adding)return;
    setAdding(true);
    setError("");
    try{onFunded(await payfairApi.fundVault(snapshot.vault.id,amount))}
    catch(e){setError(e instanceof Error ? e.message : "Could not add demo funds.")}
    finally{setAdding(false)}
  }
  return <div className="mx-auto w-full max-w-3xl space-y-5">
    <div className="pe-switch" role="group" aria-label="Wallet mode">
      <button aria-pressed={simulation} onClick={()=>setSimulation(true)}>Simulation</button>
      <button aria-pressed={!simulation} onClick={()=>setSimulation(false)}>Testnet</button>
    </div>
    {!simulation ? <NetworkWallet {...props}/> : <>
      <section className="pe-book pe-cash">
        <span className="font-mono text-xs uppercase tracking-widest">Demo cash</span>
        <h2 className="my-3 break-all text-3xl font-semibold tracking-tight sm:text-5xl">{ngn(cash)}</h2>
        <p className="mb-6 text-sm">{fx && "$"+(cash/fx.rate).toFixed(2)+" · "}{describeRate(fx)}</p>
        <div className="flex flex-wrap gap-2">
          <button onClick={askBob}>Ask Bob to buy</button>
          <button disabled={adding || !fx} onClick={()=>fx && fund(Math.round(fx.rate*10000)/100)}>+ $100</button>
          <button disabled={adding} onClick={()=>fund(100000)}>+ ₦100,000</button>
        </div>
        {error && <p role="alert">{error}</p>}
      </section>
      <section className="pe-book">
        <h2>Simulated holdings</h2>
        {!assets.length && <p>Your approved purchases will appear here.</p>}
        {assets.map(a=><div className="pe-entry" key={a.symbol+a.contract}>
          <span>{a.name}{a.contract && <small>{a.contract}</small>}</span>
          <strong>{quantity(a.units)} {a.symbol}</strong>
        </div>)}
      </section>
      <section className="pe-book">
        <h2>Recent activity</h2>
        {!history.length && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <p className="!mt-0">No simulated transactions yet. Try asking Bob to simulate a purchase or add test funds above.</p>
            <button
              type="button"
              onClick={askBob}
              className="pe-press inline-flex min-h-11 cursor-pointer items-center rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3.5 text-xs font-semibold text-[var(--pe-ink)] hover:border-[var(--pe-accent)]"
            >
              Ask Bob
            </button>
          </div>
        )}
        {history.map(t=>{
          const d = t.metadata as import("@payfair/shared").BobWalletDraft | undefined;
          const buy=d?.kind==="buy"?d:null;
          return <div className="pe-entry" key={t.id}>
            <span>{buy?"Bought "+buy.coin:t.kind==="VAULT_FUND"?"Demo top-up":t.title}<small>{new Date(t.createdAt).toLocaleString()}</small></span>
            <strong>{buy && <>+{quantity(buy.units)} {buy.symbol}</>}
              <span className="block text-xs font-normal leading-5">{buy?.funding?"−"+quantity(buy.funding.units)+" "+buy.funding.symbol:(t.kind==="VAULT_FUND"?"+":"−")+ngn(Math.abs(t.amountNgn))}</span>
            </strong>
          </div>
        })}
      </section>
      <button className="min-h-11 text-sm underline underline-offset-4" onClick={()=>openPayment({})}>Send SOL with Phantom · Devnet ↗</button>
    </>}
  </div>;
}

function NetworkWallet({
  snapshot,
  busy,
  onConnectFreighter,
  onRefreshSnapshot,
  initialPortfolio,
  onPortfolioChange,
  onNotify,
}: WalletHubProps) {
  const portfolio = initialPortfolio;
  const [loadError, setLoadError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [actionBusy, setActionBusy] = useState(false);
  const openPayment = useSolPayment();
  const [view, setView] = useState<"main" | "faucet">("main");
  const [modal, setModal] = useState<"none" | "receive" | "send" | "choose">("none");
  const [search, setSearch] = useState("");
  const [selectedChain, setSelectedChain] = useState<WalletChainId>("stellar");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [sendDest, setSendDest] = useState("");
  const [sendAmountUsd, setSendAmountUsd] = useState("5");
  const [sendError, setSendError] = useState("");
  const [tokenLookupQuery, setTokenLookupQuery] = useState("");
  const [marketIntel, setMarketIntel] = useState<Awaited<
    ReturnType<typeof payfairApi.lookupCoinGeckoToken>
  > | null>(null);
  const [marketLoading, setMarketLoading] = useState(false);

  useEffect(() => {
    if (portfolio) return;
    let active = true;
    void payfairApi.getMultiWallet(snapshot.vault.id)
      .then(data => { if (active) onPortfolioChange(data); })
      .catch(error => {
        if (active) setLoadError(error instanceof Error ? error.message : "Could not load your wallet.");
      });
    return () => { active = false; };
  }, [portfolio, snapshot.vault.id, loadAttempt, onPortfolioChange]);

  const fetchMarketIntel = useCallback(async (query: string) => {
    const q = query.trim();
    if (!q) return;
    setMarketLoading(true);
    try {
      const intel = await payfairApi.lookupCoinGeckoToken(q);
      setMarketIntel(intel);
    } catch {
      setMarketIntel(null);
    } finally {
      setMarketLoading(false);
    }
  }, []);

  useEffect(() => {
    if (modal !== "send") return;
    void fetchMarketIntel(selectedChain);
  }, [modal, selectedChain, fetchMarketIntel]);

  async function handleCreateUnifiedWallet() {
    setActionBusy(true);
    try {
      const created = await payfairApi.createMultiWallet(snapshot.vault.id);
      onPortfolioChange(created);
      await onRefreshSnapshot();
      onNotify("Wallet created.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not create wallet.");
    } finally {
      setActionBusy(false);
    }
  }

  async function handleSyncOnChain() {
    setActionBusy(true);
    try {
      const res = await payfairApi.syncMultiWallet(snapshot.vault.id);
      onPortfolioChange(res.portfolio);
      onNotify(`Synced live RPC balances across ${res.syncedChains.length} Testnet chains.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not sync on-chain balances.");
    } finally {
      setActionBusy(false);
    }
  }

  async function handleFaucet(chainId: WalletChainId) {
    setActionBusy(true);
    try {
      const res = await payfairApi.requestChainFaucet(snapshot.vault.id, chainId);
      onPortfolioChange(res.portfolio);
      onNotify(res.note);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Faucet request failed.");
    } finally {
      setActionBusy(false);
    }
  }

  async function handleSendSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSendError("");
    const amt = Number(sendAmountUsd);
    if (!sendDest.trim() || sendDest.trim().length < 8) {
      setSendError("Enter a valid destination address.");
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      setSendError("Enter an amount greater than $0.");
      return;
    }
    setActionBusy(true);
    try {
      const res = await payfairApi.sendChainTransfer(snapshot.vault.id, selectedChain, {
        destination: sendDest.trim(),
        amountUsd: amt,
      });
      onPortfolioChange(res.portfolio);
      setSendDest("");
      setModal("none");
      const confirmed = res.mode === "ON_CHAIN" && /^[0-9a-f]{64}$/i.test(res.txRef);
      onNotify(confirmed ? `Sent on Stellar Testnet. Transaction: ${res.txRef}` : "Simulation only. No tokens moved on-chain.");
    } catch (err) {
      setSendError(err instanceof Error ? err.message : "Transfer failed.");
    } finally {
      setActionBusy(false);
    }
  }

  async function copyValue(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      onNotify("Clipboard unavailable.");
    }
  }

  const chains = portfolio?.chains ?? [];
  const heldCoins = useMemo(
    () => chains.filter((c) => c.balanceUsd > 0 || c.balanceNative > 0),
    [chains]
  );

  const filteredHeldCoins = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return heldCoins;
    return heldCoins.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.symbol.toLowerCase().includes(q) ||
        c.network.toLowerCase().includes(q)
    );
  }, [heldCoins, search]);

  const evmChains = chains.filter((chain) => chain.family === "EVM");
  const tonChain = chains.find((chain) => chain.chainId === "ton");
  const suiChain = chains.find((chain) => chain.chainId === "sui");
  const stellarChain = chains.find((c) => c.chainId === "stellar");
  const solanaChain = chains.find((c) => c.chainId === "solana");

  const receiveGroups = useMemo(() => {
    const groups: Array<{
      id: string;
      title: string;
      subtitle: string;
      chainIds: WalletChainId[];
      address: string;
    }> = [];
    if (stellarChain) {
      groups.push({
        id: "stellar",
        title: "Stellar",
        subtitle: "XLM · Testnet",
        chainIds: ["stellar"],
        address: stellarChain.address,
      });
    }
    if (solanaChain) {
      groups.push({
        id: "solana",
        title: "Solana",
        subtitle: "SOL · Devnet",
        chainIds: ["solana"],
        address: solanaChain.address,
      });
    }
    return groups;
  }, [solanaChain, stellarChain]);

  const activeSendChain: ChainWalletAccount | undefined =
    chains.find((c) => c.chainId === selectedChain) ?? chains[0];

  if (loadError) {
    return (
      <div className="pe-glass-panel space-y-3 rounded-2xl p-6" role="alert">
        <p>{loadError}</p>
        <button type="button" className="rounded-lg border border-[var(--pe-border)] px-3 py-2 text-sm"
          onClick={() => { setLoadError(""); setLoadAttempt(attempt => attempt + 1); }}>Retry wallet</button>
      </div>
    );
  }

  if (!portfolio) {
    return (
      <div role="status" className="pe-glass-panel rounded-2xl p-6 text-sm text-[var(--pe-muted)]">
        Loading wallet…
      </div>
    );
  }

  if (!portfolio?.hasWallet) {
    return (
      <div className="mx-auto max-w-md">
        <div className="pe-glass-panel rounded-2xl p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)]">
            <Wallet size={24} />
          </div>
          <h2 className="mt-4 text-xl font-semibold tracking-tight">
            Create your Wallet
          </h2>
          <button type="button" className="inline-flex min-h-11 cursor-pointer items-center text-sm underline" onFocus={preparePayment} onPointerEnter={preparePayment} onClick={() => openPayment({})}>Send SOL with Phantom</button>
          <div className="mt-4 flex items-center justify-center -space-x-2">
            {(["stellar", "ethereum", "base", "polygon", "solana", "ton", "sui"] as WalletChainId[]).map(
              (cid) => (
                <ChainLogo key={cid} chainId={cid} size={30} />
              )
            )}
          </div>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              disabled={actionBusy || busy}
              onClick={() => void handleCreateUnifiedWallet()}
              className="pe-press inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-[var(--pe-invert-bg)] px-5 py-2.5 text-xs font-semibold text-[var(--pe-invert-ink)] disabled:opacity-50"
            >
              <Plus size={14} weight="bold" />
              <span>{actionBusy ? "Creating…" : "Create wallet"}</span>
            </button>
            <button
              type="button"
              disabled={actionBusy || busy}
              onClick={() => void onConnectFreighter()}
              className="pe-press inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-4 py-2.5 text-xs font-medium hover:border-[var(--pe-accent)] disabled:opacity-50"
            >
              <PlugsConnected size={14} />
              <span>Link Freighter</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Dedicated Faucet Sub-Page
  if (view === "faucet") {
    const faucetGroups: Array<{ title: string; items: ChainWalletAccount[] }> = [
      { title: "Stellar", items: stellarChain ? [stellarChain] : [] },
      { title: "EVM Wallets (Ethereum · Base · Polygon)", items: evmChains },
      { title: "Solana", items: solanaChain ? [solanaChain] : [] },
      {
        title: "TON & Sui",
        items: [tonChain, suiChain].filter(Boolean) as ChainWalletAccount[],
      },
    ];

    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setView("main")}
            className="pe-press inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3.5 py-2 text-xs font-medium"
          >
            <ArrowLeft size={14} />
            <span>Back to Wallet</span>
          </button>
          <span className="font-mono text-sm font-semibold tabular-nums">
            Balance: ${portfolio.totalUsd.toFixed(2)}
          </span>
        </div>

        <div className="pe-glass-panel rounded-2xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold tracking-tight">Faucet</h2>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void handleSyncOnChain()}
              className="pe-press inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 py-1.5 text-xs font-medium hover:border-[var(--pe-accent)] disabled:opacity-50"
            >
              <ArrowClockwise size={13} />
              <span>Sync on-chain</span>
            </button>
            <a
              href="https://lab.stellar.org/"
              target="_blank"
              rel="noreferrer"
              className="text-xs text-[var(--pe-muted)] underline"
            >
              External Stellar faucet
            </a>
          </div>

          <div className="mt-5 space-y-5">
            {faucetGroups.map((group) => (
              <div key={group.title} className="space-y-2">
                <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--pe-muted)]">
                  {group.title}
                </p>
                <div className="divide-y divide-[var(--pe-border)] rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)]/60">
                  {group.items.map((c) => (
                    <div
                      key={c.chainId}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                    >
                      <div className="flex items-center gap-3">
                        <ChainLogo chainId={c.chainId} size={34} />
                        <div>
                          <p className="text-sm font-semibold">{c.name}</p>
                          <p className="font-mono text-[11px] text-[var(--pe-muted)]">
                            ${c.balanceUsd.toFixed(2)} · {c.balanceNative} {c.symbol}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <a
                          href={c.explorerUrl}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={`View ${c.name} address on explorer`}
                          className="pe-press inline-flex min-h-9 items-center justify-center rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-card)] px-2.5 text-[var(--pe-muted)] hover:text-[var(--pe-ink)]"
                        >
                          <ArrowSquareOut size={13} />
                        </a>
                        {c.chainId === "solana" ? (
                          <a href="https://faucet.solana.com/" target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center text-sm underline">Devnet faucet ↗</a>
                        ) : <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void handleFaucet(c.chainId)}
                          className="pe-press inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-xl bg-[var(--pe-invert-bg)] px-3.5 py-1.5 text-xs font-semibold text-[var(--pe-invert-ink)] disabled:opacity-50"
                        >
                          <Drop size={13} weight="fill" />
                          <span>{c.chainId === "stellar" ? `Get ${c.symbol}` : "Simulate funding"}</span>
                        </button>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      {/* Main Balance Card — Clean, Colorful Logos, ONLY Receive / Send / Faucet */}
      <section className="pe-glass-panel rounded-2xl p-6 text-center">
        <span className="inline-block rounded-full border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--pe-muted)]">
          Testnet
        </span>
        <p className="mt-2 font-mono text-4xl font-semibold tracking-tight tabular-nums sm:text-5xl">
          ${portfolio.totalUsd.toFixed(2)}
        </p>

        {/* Active Coin Logos inside Wallet */}
        <div className="mt-4 flex items-center justify-center gap-2">
          {(heldCoins.length > 0 ? heldCoins : chains).map((c) => (
            <div key={`badge-${c.chainId}`} title={`${c.name} ($${c.balanceUsd.toFixed(2)})`}>
              <ChainLogo chainId={c.chainId} size={28} />
            </div>
          ))}
        </div>

        {/* 3 Primary Actions ONLY: Receive, Send, Faucet */}
        <div className="mx-auto mt-6 grid max-w-md grid-cols-3 gap-2.5">
          <button
            type="button"
            onClick={() => setModal("receive")}
            className="pe-press flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 py-2.5 text-xs font-semibold hover:border-[var(--pe-accent)]"
          >
            <ArrowDownLeft size={15} weight="bold" />
            <span>Receive</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSendError("");
              setSelectedChain("stellar");
              setModal("choose");
            }}
            className="pe-press flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[var(--pe-invert-bg)] px-3 py-2.5 text-xs font-semibold text-[var(--pe-invert-ink)]"
          >
            <ArrowUpRight size={15} weight="bold" />
            <span>Send</span>
          </button>

          <button
            type="button"
            onClick={() => setView("faucet")}
            className="pe-press flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 py-2.5 text-xs font-semibold hover:border-[var(--pe-accent)]"
          >
            <Drop size={15} weight="bold" />
            <span>Faucet</span>
          </button>
        </div>
      </section>


      {/* Coins Held Section (Shows ONLY owned coins; clean empty state if none) */}
      <section className="pe-glass-panel rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold">Tokens</h3>
          {heldCoins.length > 0 && (
            <div className="relative w-full sm:w-52">
              <MagnifyingGlass
                size={13}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--pe-muted)]"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search tokens…"
                aria-label="Search tokens"
                className="w-full rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] py-1.5 pl-8 pr-3 text-xs text-[var(--pe-ink)] outline-none"
              />
            </div>
          )}
        </div>

        {heldCoins.length === 0 ? (
          <div className="py-10 text-center">
            <p className="text-sm font-medium text-[var(--pe-muted)]">
              No coins yet
            </p>
            <button
              type="button"
              onClick={() => setView("faucet")}
              className="pe-press mt-4 inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl bg-[var(--pe-invert-bg)] px-4 py-2 text-xs font-semibold text-[var(--pe-invert-ink)]"
            >
              <Drop size={13} weight="fill" />
              <span>Open Faucet</span>
            </button>
          </div>
        ) : (
          <div className="mt-3 divide-y divide-[var(--pe-border)]">
            {filteredHeldCoins.map((c) => (
              <div
                key={c.chainId}
                className="flex items-center justify-between gap-3 py-3.5"
              >
                <div className="flex items-center gap-3">
                  <ChainLogo chainId={c.chainId} size={38} />
                  <div>
                    <p className="text-sm font-semibold text-[var(--pe-ink)]">
                      {c.name}
                    </p>
                    <p className="font-mono text-xs text-[var(--pe-muted)] tabular-nums">
                      {c.balanceNative} {c.symbol}
                    </p>
                  </div>
                </div>
                <p className="font-mono text-sm font-semibold tabular-nums">
                  ${c.balanceUsd.toFixed(2)}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Floating Receive Modal (No Page Shift — Grouped by Stellar, EVM, Solana, TON, Sui) */}
      {modal === "receive" && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="receive-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
        >
          <div className="pe-glass-panel max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl p-5 text-[var(--pe-ink)] shadow-2xl">
            <div className="flex items-center justify-between gap-3">
              <h3 id="receive-modal-title" className="text-base font-semibold">
                Receive
              </h3>
              <button
                type="button"
                aria-label="Close receive dialog"
                onClick={() => setModal("none")}
                className="pe-press flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl text-[var(--pe-muted)] hover:bg-[var(--pe-subtle)] hover:text-[var(--pe-ink)]"
              >
                <X size={16} />
              </button>
            </div>

            <div className="mt-4 space-y-2.5">
              {receiveGroups.map((g) => (
                <div
                  key={g.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] px-3.5 py-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex -space-x-2">
                      {g.chainIds.map((cid) => (
                        <ChainLogo key={cid} chainId={cid} size={28} />
                      ))}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold">{g.title}</p>
                      <p className="truncate font-mono text-[11px] text-[var(--pe-muted)]">
                        {shortAddress(g.address)}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyValue(`modal-${g.id}`, g.address)}
                    className="pe-press inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-[var(--pe-invert-bg)] px-3 py-1.5 text-[11px] font-semibold text-[var(--pe-invert-ink)]"
                  >
                    {copiedKey === `modal-${g.id}` ? <Check size={12} /> : <Copy size={12} />}
                    <span>{copiedKey === `modal-${g.id}` ? "Copied" : "Copy"}</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Floating Send Modal (No Page Shift) */}
      {(modal === "send" || modal === "choose") && activeSendChain && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="send-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
        >
          <div className="pe-glass-panel w-full max-w-md rounded-2xl p-5 text-[var(--pe-ink)] shadow-2xl">
            <div className="flex items-center justify-between gap-3">
              <h3 id="send-modal-title" className="text-base font-semibold">
                Send
              </h3>
              <button
                type="button"
                aria-label="Close send dialog"
                onClick={() => setModal("none")}
                className="pe-press flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl text-[var(--pe-muted)] hover:bg-[var(--pe-subtle)] hover:text-[var(--pe-ink)]"
              >
                <X size={16} />
              </button>
            </div>

            {modal === "choose" ? (
              <div className="mt-4 grid gap-3">
                <button type="button" onClick={() => setModal("send")}
                  className="pe-press flex min-h-14 cursor-pointer items-center justify-between rounded-xl border border-[var(--pe-border-strong)] px-4 text-sm font-semibold">
                  PayEven Wallet <span className="text-xs text-[var(--pe-muted)]">{activeSendChain.name} →</span>
                </button>
                <button type="button" onFocus={preparePayment} onPointerEnter={preparePayment} onClick={() => { setModal("none"); openPayment({}); }}
                  className="pe-press flex min-h-14 cursor-pointer items-center justify-between rounded-xl border border-[var(--pe-border-strong)] px-4 text-sm font-semibold">
                  Phantom <span className="text-xs text-[var(--pe-muted)]">Solana Devnet →</span>
                </button>
              </div>
            ) : <form onSubmit={handleSendSubmit} className="mt-4 space-y-4">
              <label className="block text-xs font-medium">
                Recipient ({activeSendChain.name})
                <input
                  type="text"
                  value={sendDest}
                  onChange={(e) => setSendDest(e.target.value)}
                  placeholder={
                    activeSendChain.family === "EVM"
                      ? "0x..."
                      : activeSendChain.chainId === "stellar"
                        ? "G..."
                        : "Address"
                  }
                  className="mt-1.5 w-full rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 py-2.5 font-mono text-xs text-[var(--pe-ink)] outline-none"
                />
              </label>

              <label className="block text-xs font-medium">
                Amount (USD · Available: ${activeSendChain.balanceUsd.toFixed(2)})
                <input
                  type="number"
                  min={0.5}
                  step={0.5}
                  value={sendAmountUsd}
                  onChange={(e) => setSendAmountUsd(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 py-2.5 font-mono text-xs text-[var(--pe-ink)] outline-none"
                />
              </label>

              {sendError && (
                <p role="alert" className="text-xs font-medium text-[var(--pe-ink)]">
                  {sendError}
                </p>
              )}

              {/* Pre-Send CoinGecko Mainnet Market Intelligence (strictly separate from valueless Testnet balances) */}
              <div className="rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-3 text-left">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--pe-muted)]">
                    Mainnet Token Check
                  </span>
                  <a
                    href={marketIntel?.attributionUrl || "https://www.coingecko.com"}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono text-[10px] text-[var(--pe-muted)] underline hover:text-[var(--pe-ink)]"
                  >
                    {marketIntel?.attribution === "Market data by CoinGecko" ? "Price data by CoinGecko" : marketIntel?.attribution ?? "Market data"}
                  </a>
                </div>
                <div className="mt-2 flex gap-1.5">
                  <input
                    type="text"
                    value={tokenLookupQuery}
                    onChange={(e) => setTokenLookupQuery(e.target.value)}
                    placeholder="Lookup SOL, JUP, BONK, or Solana mint…"
                    aria-label="Lookup token on CoinGecko"
                    className="w-full rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-card)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--pe-ink)] outline-none"
                  />
                  <button
                    type="button"
                    disabled={marketLoading || !tokenLookupQuery.trim()}
                    onClick={() => void fetchMarketIntel(tokenLookupQuery)}
                    className="pe-press shrink-0 cursor-pointer rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-card)] px-2.5 py-1.5 text-[11px] font-medium hover:border-[var(--pe-accent)] disabled:opacity-50"
                  >
                    Check
                  </button>
                </div>
                <p className="mt-2 text-[11px] leading-relaxed text-[var(--pe-muted)]">
                  {marketLoading
                    ? "Fetching live mainnet reference from CoinGecko…"
                    : marketIntel?.summary || "Select a network or look up any Solana token before sending."}
                </p>
              </div>

              <button
                type="submit"
                disabled={actionBusy}
                className="pe-press w-full min-h-11 cursor-pointer rounded-xl bg-[var(--pe-invert-bg)] py-2.5 text-xs font-semibold text-[var(--pe-invert-ink)] disabled:opacity-50"
              >
                {actionBusy
                  ? "Sending…"
                  : `Send $${Number(sendAmountUsd || 0).toFixed(2)} ${activeSendChain.symbol}`}
              </button>
            </form>}
          </div>
        </div>
      )}
    </div>
  );
}
