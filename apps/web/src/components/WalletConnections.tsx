"use client";
import { useEffect, useRef, useState } from "react";
import {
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
  solBalances,
  solWallets,
  watchWalletEvents,
  type SolWallet,
  type WalletConnectionStatus,
} from "@/lib/connectedWallets";
import { useSolPayment } from "./SolPayment";

function statusNote(status: WalletConnectionStatus | undefined): string | null {
  if (status === "locked") return "Wallet locked — unlock and reconnect to verify.";
  if (status === "account-changed") return "Active wallet account changed — reconnect or forget.";
  if (status === "disconnected") return "Disconnected — reconnect when ready.";
  if (status === "unavailable") return "Wallet extension unavailable in this browser.";
  return null;
}

export function WalletConnections({
  id,
  onFreighter,
  canLink,
}: {
  id: string;
  onFreighter: () => Promise<void>;
  canLink: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [revision, refresh] = useState(0);
  const [balances, setBalances] = useState<Awaited<ReturnType<typeof solBalances>>>([]);
  const [rememberOptIn, setRememberState] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pay = useSolPayment();

  const accounts = connections(id);
  const statuses = connectionStatuses(id);
  const remembered = getRememberedAddresses(id);

  // Restore trusted connections for this account only when opted in, and listen for provider events.
  useEffect(() => {
    let active = true;
    setRememberState(getRememberOptIn(id));
    void restoreTrustedConnections(id).then(() => {
      if (active) refresh((n) => n + 1);
    });
    const stopWatching = watchWalletEvents(id, () => {
      if (active) refresh((n) => n + 1);
    });
    return () => {
      active = false;
      stopWatching();
    };
  }, [id]);

  useEffect(() => {
    let active = true;
    solBalances(id)
      .then((rows) => {
        if (active) setBalances(rows);
      })
      .catch(() => {
        if (active) setError("Balances unavailable");
      });
    return () => {
      active = false;
    };
  }, [id, revision]);

  async function link(name: SolWallet) {
    setError("");
    setBusy(true);
    try {
      if (accounts.has(name)) {
        await disconnectWallet(id, name);
      } else {
        await connect(id, name);
      }
      refresh((n) => n + 1);
      dialog.current?.close();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Connection failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleForget(name: SolWallet) {
    setError("");
    setBusy(true);
    try {
      await forgetWallet(id, name);
      refresh((n) => n + 1);
    } finally {
      setBusy(false);
    }
  }

  function handleToggleRemember(next: boolean) {
    setRememberOptIn(id, next);
    setRememberState(next);
    refresh((n) => n + 1);
  }

  const rememberedDisconnected = solWallets
    .filter((name) => !accounts.has(name) && Boolean(remembered[name]))
    .map((name) => ({
      name,
      address: remembered[name]!,
      status: statuses.get(name) ?? "disconnected",
    }));

  const button =
    "pe-press inline-flex min-h-11 items-center justify-center rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-4 text-sm font-medium disabled:opacity-50";

  return (
    <>
      <button
        type="button"
        className={button}
        onClick={() => {
          setError("");
          dialog.current?.showModal();
        }}
      >
        Connect wallet
      </button>

      {(accounts.size > 0 || rememberedDisconnected.length > 0) && (
        <div className="w-full space-y-2 text-left text-sm">
          {[...accounts].map(([name, address]) => {
            const row = balances.find((b) => b.name === name && b.address === address);
            return (
              <div
                key={name}
                className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--pe-border)] pt-3"
              >
                <div>
                  <strong>{name} · Devnet</strong>
                  <p className="font-mono text-xs">
                    {address.slice(0, 5)}…{address.slice(-4)} ·{" "}
                    {!row
                      ? "Checking…"
                      : row.amount === null
                        ? "Unavailable"
                        : `${row.amount} SOL`}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" className={button} onClick={() => pay({ wallet: name })}>
                    Send
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    className={button}
                    onClick={() => void link(name)}
                  >
                    Disconnect
                  </button>
                  {remembered[name] && (
                    <button
                      type="button"
                      disabled={busy}
                      className="min-h-11 px-2 text-xs text-[var(--pe-muted)] underline"
                      onClick={() => void handleForget(name)}
                    >
                      Forget
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {rememberedDisconnected.map(({ name, address, status }) => {
            const note = statusNote(status);
            return (
              <div
                key={`rem-${name}`}
                className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--pe-border)] pt-3 opacity-85"
              >
                <div>
                  <strong>{name} · Remembered</strong>
                  <p className="font-mono text-xs">
                    {address.slice(0, 5)}…{address.slice(-4)}
                  </p>
                  {note && <p className="text-xs text-[var(--pe-muted)]">{note}</p>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    className={button}
                    onClick={() => void link(name)}
                  >
                    Reconnect
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    className="min-h-11 px-2 text-xs text-[var(--pe-muted)] underline"
                    onClick={() => void handleForget(name)}
                  >
                    Forget
                  </button>
                </div>
              </div>
            );
          })}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--pe-border)] pt-2">
            {accounts.size > 0 && (
              <button
                type="button"
                className="min-h-11 underline"
                onClick={() => refresh((n) => n + 1)}
              >
                Refresh balances
              </button>
            )}
            {rememberOptIn && (
              <button
                type="button"
                disabled={busy}
                className="min-h-11 text-xs text-[var(--pe-muted)] underline"
                onClick={() => {
                  setBusy(true);
                  void forgetAllWallets(id).finally(() => {
                    setRememberState(false);
                    setBusy(false);
                    refresh((n) => n + 1);
                  });
                }}
              >
                Forget all remembered wallets
              </button>
            )}
          </div>
        </div>
      )}

      <dialog
        ref={dialog}
        aria-label="Connect wallet"
        className="m-auto w-[min(90vw,24rem)] rounded-3xl border border-[var(--pe-border-strong)] bg-[var(--pe-card-solid)] p-5 text-left text-[var(--pe-ink)] backdrop:bg-black/60"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Connect wallet</h2>
          <button type="button" onClick={() => dialog.current?.close()} className="min-h-11 px-2">
            Close
          </button>
        </div>

        <label className="mt-3 mb-3 flex cursor-pointer items-start gap-2.5 rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-3 text-xs">
          <input
            type="checkbox"
            checked={rememberOptIn}
            onChange={(e) => handleToggleRemember(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0"
          />
          <span>
            <strong className="block text-[var(--pe-ink)]">
              Remember public addresses for this account
            </strong>
            <span className="text-[var(--pe-muted)]">
              Opt-in. Stores public addresses only (never keys or signatures) and restores only trusted connections after verifying the active wallet.
            </span>
          </span>
        </label>

        <div className="grid gap-2">
          {solWallets.map((name) => (
            <button
              key={name}
              type="button"
              disabled={busy}
              className={button}
              onClick={() => void link(name)}
            >
              {accounts.has(name) ? "Disconnect " : ""}
              {name} · Solana
            </button>
          ))}
          {canLink && (
            <button
              type="button"
              className={button}
              disabled={busy}
              onClick={() => {
                dialog.current?.close();
                void onFreighter();
              }}
            >
              Freighter · Stellar
            </button>
          )}
        </div>
        {error && (
          <p role="alert" className="mt-3 text-sm">
            {error}
          </p>
        )}
      </dialog>
    </>
  );
}
