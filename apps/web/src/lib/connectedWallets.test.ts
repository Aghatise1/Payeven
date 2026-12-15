import assert from "node:assert/strict";
import { beforeEach, it } from "node:test";
import type { PublicKey, Transaction } from "@solana/web3.js";
import {
  clearConnections,
  connect,
  connections,
  connectionStatuses,
  disconnectWallet,
  forgetAllWallets,
  forgetWallet,
  getRememberedAddresses,
  getRememberOptIn,
  restoreTrustedConnections,
  setRememberOptIn,
  walletSummary,
  watchWalletEvents,
  type WalletProvider,
} from "./connectedWallets";

const ADDR_A = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const ADDR_B = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";

function fakeKey(addr: string): PublicKey {
  return { toBase58: () => addr } as unknown as PublicKey;
}

function makeFakeProvider(opts: {
  address: string;
  trustedShouldFail?: boolean;
  trustedAddress?: string;
}) {
  const listeners: Record<string, Array<(arg?: PublicKey | null) => void>> = {
    accountChanged: [],
    disconnect: [],
  };
  let disconnected = false;
  const prov: WalletProvider & {
    emit(event: "accountChanged" | "disconnect", arg?: PublicKey | null): void;
    wasDisconnected(): boolean;
  } = {
    publicKey: fakeKey(opts.address),
    async connect(options?: { onlyIfTrusted?: boolean }) {
      if (options?.onlyIfTrusted) {
        if (opts.trustedShouldFail) throw new Error("Wallet locked");
        return { publicKey: fakeKey(opts.trustedAddress ?? opts.address) };
      }
      return { publicKey: fakeKey(opts.address) };
    },
    async signTransaction(tx: Transaction) {
      return tx;
    },
    async disconnect() {
      disconnected = true;
    },
    on(event, handler) {
      listeners[event].push(handler);
    },
    off(event, handler) {
      listeners[event] = listeners[event].filter((h) => h !== handler);
    },
    emit(event, arg) {
      for (const fn of listeners[event]) fn(arg);
    },
    wasDisconnected() {
      return disconnected;
    },
  };
  return prov;
}

function installFakeWindow() {
  const store = new Map<string, string>();
  const win: Record<string, unknown> = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => store.clear(),
    },
  };
  (globalThis as unknown as { window: unknown }).window = win;
  return { win, store };
}

beforeEach(() => {
  clearConnections();
  installFakeWindow();
});

it("defaults opt-in remember to OFF, stores public addresses only per account, and isolates accounts", async () => {
  const { win, store } = installFakeWindow();
  win.phantom = { solana: makeFakeProvider({ address: ADDR_A }) };

  assert.equal(getRememberOptIn("vault_a"), false);
  await connect("vault_a", "Phantom");
  assert.equal(connections("vault_a").get("Phantom"), ADDR_A);
  assert.equal(store.size, 0);

  // Opt in for vault_a only.
  setRememberOptIn("vault_a", true);
  assert.equal(getRememberOptIn("vault_a"), true);
  assert.equal(getRememberOptIn("vault_b"), false);
  assert.equal(getRememberedAddresses("vault_a").Phantom, ADDR_A);
  assert.deepEqual(getRememberedAddresses("vault_b"), {});

  // Verify stored JSON contains only optIn + public address (never keys, signatures, or permissions).
  const raw = [...store.values()][0];
  assert.doesNotMatch(raw, /secret|private|signature|permission|token/i);

  // Logout clears in-memory sessions without leaking vault_a into vault_b.
  clearConnections();
  assert.equal(connections("vault_a").size, 0);
  assert.equal(connections("vault_b").size, 0);
});

it("restores only trusted connections after verifying active provider and address, and handles locked/changed wallets", async () => {
  const { win } = installFakeWindow();
  const phantom = makeFakeProvider({ address: ADDR_A });
  const solflare = makeFakeProvider({ address: ADDR_B, trustedShouldFail: true });
  win.phantom = { solana: phantom };
  win.solflare = solflare;

  setRememberOptIn("vault_a", true);
  await connect("vault_a", "Phantom");
  await connect("vault_a", "Solflare");
  clearConnections();

  // Trusted restore: Phantom matches -> connected; Solflare locked -> locked (not connected).
  const res1 = await restoreTrustedConnections("vault_a");
  assert.equal(res1.Phantom, "connected");
  assert.equal(res1.Solflare, "locked");
  assert.equal(connections("vault_a").get("Phantom"), ADDR_A);
  assert.equal(connections("vault_a").has("Solflare"), false);

  // Now simulate account change on Phantom before next trusted restore -> must NOT trust new address.
  clearConnections();
  win.phantom = { solana: makeFakeProvider({ address: ADDR_B, trustedAddress: ADDR_B }) };
  const res2 = await restoreTrustedConnections("vault_a");
  assert.equal(res2.Phantom, "account-changed");
  assert.equal(connections("vault_a").has("Phantom"), false);
  assert.equal(connectionStatuses("vault_a").get("Phantom"), "account-changed");
});

it("handles live accountChanged, disconnect, forget, and forgetAll events cleanly", async () => {
  const { win } = installFakeWindow();
  const phantom = makeFakeProvider({ address: ADDR_A });
  win.phantom = { solana: phantom };

  setRememberOptIn("vault_a", true);
  await connect("vault_a", "Phantom");

  let updates = 0;
  const stop = watchWalletEvents("vault_a", () => {
    updates += 1;
  });

  // Live account switch inside wallet extension clears active connection and flags account-changed.
  phantom.emit("accountChanged", fakeKey(ADDR_B));
  assert.equal(connections("vault_a").has("Phantom"), false);
  assert.equal(connectionStatuses("vault_a").get("Phantom"), "account-changed");
  assert.ok(updates >= 1);

  // Reconnect and test disconnect vs forget.
  await connect("vault_a", "Phantom");
  await disconnectWallet("vault_a", "Phantom");
  assert.equal(connections("vault_a").has("Phantom"), false);
  assert.equal(getRememberedAddresses("vault_a").Phantom, ADDR_A);

  await forgetWallet("vault_a", "Phantom");
  assert.equal(getRememberedAddresses("vault_a").Phantom, undefined);

  await connect("vault_a", "Phantom");
  await forgetAllWallets("vault_a");
  assert.equal(getRememberOptIn("vault_a"), false);
  assert.equal(connections("vault_a").size, 0);
  stop();
});

it("Bob walletSummary counts duplicate addresses across multiple providers once", async (t) => {
  const { win } = installFakeWindow();
  // Both Phantom and Solflare return the exact same public address!
  win.phantom = { solana: makeFakeProvider({ address: ADDR_A }) };
  win.solflare = makeFakeProvider({ address: ADDR_A });

  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ jsonrpc: "2.0", id: 1, result: { value: 2_500_000_000 } }),
  );

  await connect("vault_a", "Phantom");
  await connect("vault_a", "Solflare");

  const summary = await walletSummary("vault_a");
  assert.match(summary, /Total across 1 unique account: 2\.5 SOL \(duplicate address counted once\)/);
});
