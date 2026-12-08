"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { payfairApi } from "../lib/api";

function base64(data: ArrayBuffer | Uint8Array) {
  return btoa(String.fromCharCode(...new Uint8Array(data)));
}

export function WalletRecovery({ vaultId, onClose }: { vaultId: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef<AbortController | null>(null);
  const [pin, setPin] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [recovery, setRecovery] = useState<Awaited<ReturnType<typeof payfairApi.getTestnetWalletRecovery>> | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    dialog.current?.showModal();
    return () => request.current?.abort();
  }, []);

  async function verify(event: FormEvent) {
    event.preventDefault();
    if (request.current) return;
    setNotice("");
    setBusy(true);
    const controller = new AbortController();
    request.current = controller;
    try {
      const backup = await payfairApi.getTestnetWalletRecovery(vaultId, pin, controller.signal);
      if (!controller.signal.aborted) setRecovery(backup);
    } catch (error) {
      if (!controller.signal.aborted) setNotice(error instanceof Error ? error.message : "Could not open recovery.");
    } finally {
      request.current = null;
      if (!controller.signal.aborted) {
        setPin("");
        setBusy(false);
      }
    }
  }

  async function download(event: FormEvent) {
    event.preventDefault();
    if (!recovery || busy) return;
    setBusy(true);
    setNotice("");
    try {
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const enc = new TextEncoder();
      const material = await crypto.subtle.importKey("raw", enc.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
      const iterations = 600_000;
      const key = await crypto.subtle.deriveKey(
        { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
        material, { name: "AES-GCM", length: 256 }, false, ["encrypt"],
      );
      const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(recovery.secretKey));
      const payload = {
        format: "payeven-stellar-backup-v1", network: recovery.network, publicKey: recovery.publicKey,
        encryption: "AES-256-GCM", keyDerivation: "PBKDF2-SHA256", iterations,
        salt: base64(salt), iv: base64(iv), encryptedSecret: base64(ciphertext),
      };
      const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "payeven-testnet-wallet-backup.json";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setPassphrase("");
      setNotice("Encrypted backup downloaded. Keep its passphrase separately.");
    } catch {
      setNotice("Could not encrypt the backup. Try again over HTTPS or on localhost.");
    } finally {
      setBusy(false);
    }
  }

  const inputStyle = "mt-1 w-full rounded-xl border bg-[var(--pe-subtle)] px-3 py-2 text-base";
  const actionStyle = "pe-press min-h-11 rounded-xl border px-3 text-sm font-semibold disabled:opacity-50";
  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="backup-title"
      className="pe-chat-history pe-modal m-auto max-h-[85dvh] w-[min(92vw,30rem)] overflow-y-auto rounded-2xl border bg-[var(--pe-card-solid)] p-5 text-[var(--pe-ink)]">
      <div className="flex items-center justify-between gap-3">
        <h3 id="backup-title" className="text-lg font-semibold">Back up Testnet wallet</h3>
        <button type="button" className={actionStyle} onClick={() => dialog.current?.close()}>Close</button>
      </div>
      {!recovery ? (
        <form className="mt-4 space-y-3" onSubmit={verify}>
          <p className="text-sm text-[var(--pe-muted)]">Your Stellar secret key controls this wallet. Enter your app PIN to access the backup.</p>
          <label className="block text-sm">App PIN
            <input className={inputStyle} type="password" inputMode="numeric" autoComplete="off" maxLength={4}
              pattern="[0-9]{4}" required value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))} />
          </label>
          <button disabled={busy} className={actionStyle}>{busy ? "Verifying…" : "Continue to backup"}</button>
        </form>
      ) : (
        <div className="mt-4 space-y-4">
          <p className="text-sm text-[var(--pe-muted)]">Keep the secret private. The backup file uses its own passphrase, separate from your app PIN or device passkey.</p>
          <button className={actionStyle} onClick={() => setRevealed((value) => !value)}>
            {revealed ? "Hide secret key" : "Reveal secret key"}
          </button>
          {revealed && (
            <div className="space-y-2 rounded-xl border p-3">
              <code className="block break-all">{recovery.secretKey}</code>
              <button className={actionStyle} onClick={async () => {
                try {
                  await navigator.clipboard.writeText(recovery.secretKey);
                  setNotice("Secret copied. Clear your clipboard after saving it.");
                } catch {
                  setNotice("Clipboard unavailable. Select the key to copy it.");
                }
              }}>Copy secret key</button>
            </div>
          )}
          <form className="space-y-3" onSubmit={download}>
            <label className="block text-sm">Backup passphrase (12 characters or more)
              <input className={inputStyle} type="password" autoComplete="new-password" minLength={12} required
                value={passphrase} onChange={(event) => setPassphrase(event.target.value)} />
            </label>
            <button disabled={busy} className={actionStyle}>{busy ? "Encrypting…" : "Download encrypted backup"}</button>
          </form>
        </div>
      )}
      {notice && <p className="mt-3 text-sm" role="status">{notice}</p>}
    </dialog>
  );
}
