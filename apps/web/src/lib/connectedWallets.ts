import type { PublicKey, Transaction } from "@solana/web3.js";

export const solWallets = ["Phantom", "Solflare", "Backpack"] as const;
export type SolWallet = typeof solWallets[number];
type Provider = {
  publicKey?: PublicKey;
  connect(): Promise<{ publicKey?: PublicKey } | void>;
  signTransaction(transaction: Transaction): Promise<Transaction>;
  disconnect?(): Promise<void>;
};
export function provider(name: SolWallet) {
  const w = window as Window & { phantom?: {solana?: Provider}; solflare?: Provider; backpack?: Provider };
  return name === "Phantom" ? w.phantom?.solana : name === "Solflare" ? w.solflare : w.backpack;
}

// Public addresses only. Do not persist authorisations across browser sessions.
const sessions = new Map<string, Map<SolWallet,string>>();
export function connections(id: string) {
  if (!sessions.has(id)) sessions.set(id,new Map());
  return sessions.get(id)!;
}
export function clearConnections(){sessions.clear()}

export async function connect(id: string,name: SolWallet,expected?: string) {
  const wallet = provider(name);
  if (!wallet?.signTransaction) throw new Error("Open PayEven in a browser with " + name + " installed.");
  const result = await wallet.connect();
  const publicKey = result?.publicKey ?? wallet.publicKey;
  if (!publicKey) throw new Error("Connection cancelled.");
  const address = publicKey.toBase58();
  if (expected && address !== expected) throw new Error("Account changed. Reconnect in Wallet before signing.");
  connections(id).set(name,address);
  return {wallet,publicKey};
}

export async function solBalances(id: string) {
  const entries = [...connections(id)];
  if (!entries.length) return [];
  const {DEVNET_RPC} = await import("./solanaCheckout");
  return Promise.all(entries.map(async ([name,address]) => {
    try {
      const res = await fetch(DEVNET_RPC, {method:"POST", headers:{"Content-Type":"application/json"},
        signal:AbortSignal.timeout(7500), body:JSON.stringify({jsonrpc:"2.0",id:1,method:"getBalance",params:[address,{commitment:"confirmed"}]})});
      const n = (await res.json()).result?.value;
      if (!res.ok || !Number.isSafeInteger(n) || n < 0) throw new Error();
      return {name,address,amount:n/1e9};
    } catch { return {name,address,amount:null}; }
  }));
}
export async function walletSummary(id:string){
  const rows=await solBalances(id);
  if(!rows.length)return "Open Wallet → Testnet → Connect wallet to link a Solana account.";
  const unique=new Map(rows.map(r=>[r.address,r.amount]));
  const values=[...unique.values()];
  return ["Connected Solana wallets · Devnet", ...rows.map(r=>r.name+" · "+r.address.slice(0,5)+"…"+r.address.slice(-4)+" · "+(r.amount===null?"Balance unavailable":r.amount+" SOL")),
    values.includes(null)?"Some balances are unavailable.":"Total across unique accounts: "+Number(values.reduce<number>((sum,x)=>sum+(x??0),0).toFixed(9))+" SOL"].join("\n");
}
