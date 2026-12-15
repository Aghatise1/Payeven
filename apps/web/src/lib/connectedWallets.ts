import type { PublicKey, Transaction } from "@solana/web3.js";

export const solWallets = ["Phantom", "Solflare", "Backpack"] as const;
export type SolWallet = (typeof solWallets)[number];

export type WalletConnectionStatus =
  | "connected"
  | "locked"
  | "account-changed"
  | "disconnected"
  | "unavailable";

export interface WalletProvider {
  publicKey?: PublicKey;
  isConnected?: boolean;
  connect(options?: { onlyIfTrusted?: boolean }): Promise<{ publicKey?: PublicKey } | void>;
  signTransaction(transaction: Transaction): Promise<Transaction>;
  disconnect?(): Promise<void>;
  on?(event: "accountChanged" | "disconnect", handler: (arg?: PublicKey | null) => void): void;
  off?(event: "accountChanged" | "disconnect", handler: (arg?: PublicKey | null) => void): void;
  removeListener?(
    event: "accountChanged" | "disconnect",
    handler: (arg?: PublicKey | null) => void,
  ): void;
}

const BASE58_PUBKEY_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const STORAGE_PREFIX = "payeven_remembered_wallets_v1:";

interface RememberedPayload {
  optIn: boolean;
  /** Public base58 addresses only. Never store private keys, permissions or signatures. */
  addresses: Partial<Record<SolWallet, string>>;
}

function storageKey(id: string): string {
  return `${STORAGE_PREFIX}${id}`;
}

function isValidPublicAddress(value: unknown): value is string {
  return typeof value === "string" && BASE58_PUBKEY_RE.test(value);
}

function readRemembered(id: string): RememberedPayload {
  if (typeof window === "undefined" || !id) return { optIn: false, addresses: {} };
  try {
    const raw = window.localStorage.getItem(storageKey(id));
    if (!raw) return { optIn: false, addresses: {} };
    const parsed = JSON.parse(raw) as Partial<RememberedPayload>;
    if (parsed.optIn !== true) return { optIn: false, addresses: {} };
    const addresses: Partial<Record<SolWallet, string>> = {};
    if (parsed.addresses && typeof parsed.addresses === "object") {
      for (const name of solWallets) {
        const candidate = parsed.addresses[name];
        if (isValidPublicAddress(candidate)) {
          addresses[name] = candidate;
        }
      }
    }
    return { optIn: true, addresses };
  } catch {
    return { optIn: false, addresses: {} };
  }
}

function writeRemembered(id: string, payload: RememberedPayload): void {
  if (typeof window === "undefined" || !id) return;
  try {
    if (!payload.optIn) {
      window.localStorage.removeItem(storageKey(id));
      return;
    }
    const cleanAddresses: Partial<Record<SolWallet, string>> = {};
    for (const name of solWallets) {
      const candidate = payload.addresses[name];
      if (isValidPublicAddress(candidate)) {
        cleanAddresses[name] = candidate;
      }
    }
    window.localStorage.setItem(
      storageKey(id),
      JSON.stringify({ optIn: true, addresses: cleanAddresses }),
    );
  } catch {
    // Storage may be restricted in private browsing; in-memory connections still work.
  }
}

export function provider(name: SolWallet): WalletProvider | undefined {
  if (typeof window === "undefined") return undefined;
  const w = window as Window & {
    phantom?: { solana?: WalletProvider };
    solflare?: WalletProvider;
    backpack?: WalletProvider;
  };
  return name === "Phantom" ? w.phantom?.solana : name === "Solflare" ? w.solflare : w.backpack;
}

// Active verified in-memory connections per account id.
const sessions = new Map<string, Map<SolWallet, string>>();
const statuses = new Map<string, Map<SolWallet, WalletConnectionStatus>>();

export function connections(id: string): Map<SolWallet, string> {
  if (!sessions.has(id)) sessions.set(id, new Map());
  return sessions.get(id)!;
}

export function connectionStatuses(id: string): Map<SolWallet, WalletConnectionStatus> {
  if (!statuses.has(id)) statuses.set(id, new Map());
  return statuses.get(id)!;
}

export function clearConnections(): void {
  sessions.clear();
  statuses.clear();
}

export function getRememberOptIn(id: string): boolean {
  return readRemembered(id).optIn;
}

export function getRememberedAddresses(id: string): Partial<Record<SolWallet, string>> {
  return readRemembered(id).addresses;
}

export function setRememberOptIn(id: string, enabled: boolean): void {
  if (!enabled) {
    writeRemembered(id, { optIn: false, addresses: {} });
    return;
  }
  const existing = readRemembered(id).addresses;
  const active = connections(id);
  const merged: Partial<Record<SolWallet, string>> = { ...existing };
  for (const [name, address] of active) {
    if (isValidPublicAddress(address)) merged[name] = address;
  }
  writeRemembered(id, { optIn: true, addresses: merged });
}

export async function connect(id: string, name: SolWallet, expected?: string) {
  const wallet = provider(name);
  if (!wallet?.signTransaction) {
    throw new Error("Open PayEven in a browser with " + name + " installed.");
  }
  const result = await wallet.connect();
  const publicKey = result?.publicKey ?? wallet.publicKey;
  if (!publicKey) throw new Error("Connection cancelled.");
  const address = publicKey.toBase58();
  if (!isValidPublicAddress(address)) {
    throw new Error("Wallet returned an invalid public address.");
  }
  if (expected && address !== expected) {
    connectionStatuses(id).set(name, "account-changed");
    throw new Error("Account changed. Reconnect in Wallet before signing.");
  }
  connections(id).set(name, address);
  connectionStatuses(id).set(name, "connected");
  if (getRememberOptIn(id)) {
    const remembered = readRemembered(id);
    remembered.addresses[name] = address;
    writeRemembered(id, remembered);
  }
  return { wallet, publicKey };
}

export async function disconnectWallet(id: string, name: SolWallet): Promise<void> {
  try {
    await provider(name)?.disconnect?.();
  } catch {
    // Continue clearing local session state even if extension disconnect rejects.
  }
  connections(id).delete(name);
  connectionStatuses(id).set(name, "disconnected");
}

export async function forgetWallet(id: string, name: SolWallet): Promise<void> {
  await disconnectWallet(id, name);
  connectionStatuses(id).delete(name);
  const remembered = readRemembered(id);
  if (remembered.optIn && remembered.addresses[name]) {
    delete remembered.addresses[name];
    writeRemembered(id, remembered);
  }
}

export async function forgetAllWallets(id: string): Promise<void> {
  for (const name of solWallets) {
    if (connections(id).has(name)) {
      await disconnectWallet(id, name);
    }
  }
  connections(id).clear();
  connectionStatuses(id).clear();
  writeRemembered(id, { optIn: false, addresses: {} });
}

/**
 * Restores only previously opted-in public addresses for this account using silent
 * trusted-only provider connection, verifying both provider presence and active address.
 */
export async function restoreTrustedConnections(
  id: string,
): Promise<Record<SolWallet, WalletConnectionStatus | undefined>> {
  const remembered = readRemembered(id);
  const outcome: Record<SolWallet, WalletConnectionStatus | undefined> = {
    Phantom: undefined,
    Solflare: undefined,
    Backpack: undefined,
  };
  if (!remembered.optIn) return outcome;

  const activeMap = connections(id);
  const statusMap = connectionStatuses(id);

  for (const name of solWallets) {
    const expectedAddress = remembered.addresses[name];
    if (!expectedAddress) continue;

    const wallet = provider(name);
    if (!wallet?.signTransaction) {
      activeMap.delete(name);
      statusMap.set(name, "unavailable");
      outcome[name] = "unavailable";
      continue;
    }

    try {
      const result = await wallet.connect({ onlyIfTrusted: true });
      const publicKey = result?.publicKey ?? wallet.publicKey;
      const actualAddress = publicKey?.toBase58();
      if (!actualAddress || !isValidPublicAddress(actualAddress)) {
        activeMap.delete(name);
        statusMap.set(name, "locked");
        outcome[name] = "locked";
        continue;
      }
      if (actualAddress !== expectedAddress) {
        activeMap.delete(name);
        statusMap.set(name, "account-changed");
        outcome[name] = "account-changed";
        continue;
      }
      activeMap.set(name, actualAddress);
      statusMap.set(name, "connected");
      outcome[name] = "connected";
    } catch {
      activeMap.delete(name);
      statusMap.set(name, "locked");
      outcome[name] = "locked";
    }
  }

  return outcome;
}

/**
 * Watches installed wallet providers for account changes, locking, and disconnect events.
 */
export function watchWalletEvents(id: string, onChange: () => void): () => void {
  const cleanups: Array<() => void> = [];

  for (const name of solWallets) {
    const wallet = provider(name);
    if (!wallet?.on) continue;

    const handleAccountChanged = (nextKey?: PublicKey | null) => {
      const activeMap = connections(id);
      const statusMap = connectionStatuses(id);
      const current = activeMap.get(name) ?? getRememberedAddresses(id)[name];
      if (!current) return;
      const nextAddress = nextKey?.toBase58();
      if (!nextAddress) {
        activeMap.delete(name);
        statusMap.set(name, "locked");
      } else if (nextAddress !== current) {
        activeMap.delete(name);
        statusMap.set(name, "account-changed");
      } else {
        activeMap.set(name, nextAddress);
        statusMap.set(name, "connected");
      }
      onChange();
    };

    const handleDisconnect = () => {
      const activeMap = connections(id);
      const statusMap = connectionStatuses(id);
      if (activeMap.has(name) || getRememberedAddresses(id)[name]) {
        activeMap.delete(name);
        statusMap.set(name, "disconnected");
        onChange();
      }
    };

    wallet.on("accountChanged", handleAccountChanged);
    wallet.on("disconnect", handleDisconnect);

    cleanups.push(() => {
      wallet.off?.("accountChanged", handleAccountChanged);
      wallet.removeListener?.("accountChanged", handleAccountChanged);
      wallet.off?.("disconnect", handleDisconnect);
      wallet.removeListener?.("disconnect", handleDisconnect);
    });
  }

  return () => {
    for (const fn of cleanups) fn();
  };
}

export async function solBalances(id: string) {
  const entries = [...connections(id)];
  if (!entries.length) return [];
  const { DEVNET_RPC } = await import("./solanaCheckout");
  return Promise.all(
    entries.map(async ([name, address]) => {
      try {
        const res = await fetch(DEVNET_RPC, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(7500),
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "getBalance",
            params: [address, { commitment: "confirmed" }],
          }),
        });
        const n = (await res.json()).result?.value;
        if (!res.ok || !Number.isSafeInteger(n) || n < 0) throw new Error();
        return { name, address, amount: n / 1e9 };
      } catch {
        return { name, address, amount: null };
      }
    }),
  );
}

export async function walletSummary(id: string) {
  const rows = await solBalances(id);
  if (!rows.length) {
    return "Open Wallet → Testnet → Connect wallet to link a Solana account.";
  }
  // Deduplicate identical public addresses so Bob counts each unique address once.
  const unique = new Map<string, number | null>();
  for (const row of rows) {
    const existing = unique.get(row.address);
    if (existing === undefined || existing === null) {
      unique.set(row.address, row.amount);
    }
  }
  const hasDuplicates = unique.size < rows.length;
  const values = [...unique.values()];
  return [
    "Connected Solana wallets · Devnet",
    ...rows.map(
      (r) =>
        `${r.name} · ${r.address.slice(0, 5)}…${r.address.slice(-4)} · ${
          r.amount === null ? "Balance unavailable" : `${r.amount} SOL`
        }`,
    ),
    values.includes(null)
      ? "Some balances are unavailable."
      : `Total across ${unique.size} unique account${unique.size === 1 ? "" : "s"}: ${Number(
          values.reduce<number>((sum, x) => sum + (x ?? 0), 0).toFixed(9),
        )} SOL${hasDuplicates ? " (duplicate address counted once)" : ""}`,
  ].join("\n");
}
