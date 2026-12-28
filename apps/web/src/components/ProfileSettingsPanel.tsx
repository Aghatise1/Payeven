"use client";
import { PinReset } from "./PinReset";

import { useEffect, useState } from "react";
import { startGoogleOAuth } from "../lib/googleOAuth";
import { payfairApi } from "../lib/api";
import { WalletRecovery } from "./WalletRecovery";
import {
  ArrowClockwise,
  ArrowSquareOut,
  Check,
  Copy,
  Fingerprint,
  Key,
  Lightning,
  Moon,
  PaperPlaneTilt,
  Printer,
  Prohibit,
  SignOut,
  Sun,
  Wallet,
} from "@phosphor-icons/react";
import {
  formatNgn,
  MAX_SUB_CARDS,
  ngnToXlm,
  stellarExplorerTxUrl,
  type AuthUser,
  type VaultAccount,
} from "@payfair/shared";

interface ProfileSettingsPanelProps {
  onSignOut: () => Promise<void>;
  authUser: AuthUser | null;
  vault: VaultAccount;
  stellarNetwork: string;
  theme: "light" | "dark";
  busy: boolean;
  onToggleTheme: () => void;
  onConnectFreighter: () => Promise<void>;
  onCreateFreshWallet: () => Promise<void>;
  onPinTimeoutChange: (minutes: number) => Promise<void>;
  onOpenTurboModal: () => void;
  onRequestKillSwitch: () => void;
  onRequestResetDemo: () => void;
  onNotify: (msg: string) => void;
}

const TIMEZONES = [
  "Africa/Lagos",
  "Europe/London",
  "UTC",
  "America/New_York",
  "America/Los_Angeles",
  "Asia/Dubai",
];

export function ProfileSettingsPanel({
  onSignOut,
  authUser,
  vault,
  stellarNetwork,
  theme,
  busy,
  onToggleTheme,
  onConnectFreighter,
  onCreateFreshWallet,
  onPinTimeoutChange,
  onOpenTurboModal,
  onRequestKillSwitch,
  onRequestResetDemo,
  onNotify,
}: ProfileSettingsPanelProps) {
  const isTurbo = vault.autonomyMode === "TURBO";
  const [copiedAddr, setCopiedAddr] = useState(false);

  // Profile & timezone preferences
  const [displayName, setDisplayName] = useState(
    authUser?.name || vault.displayName
  );
  const [timezone, setTimezone] = useState("Africa/Lagos");

  // Security: Passkey & separate App PIN
  const [passkeyEnrolled, setPasskeyEnrolled] = useState(false);
  const [passkeyStatus, setPasskeyStatus] = useState<string | null>(null);
  const [walletBusy, setWalletBusy] = useState<"create" | "faucet" | null>(null);
  const [walletBalance, setWalletBalance] = useState<string | null>(null);
  const [balanceStatus, setBalanceStatus] = useState<"loading" | "ready" | "unavailable">("loading");
  const [balanceRefresh, setBalanceRefresh] = useState(0);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [pinSaving, setPinSaving] = useState(false);
  const [googleConnecting, setGoogleConnecting] = useState(false);

  useEffect(() => {
    if (!vault.stellarPublicKey) return;
    const controller = new AbortController();
    setBalanceStatus("loading");
    void payfairApi.getTestnetWalletBalance(vault.id, controller.signal)
      .then(({ balance }) => {
        if (controller.signal.aborted) return;
        setWalletBalance(balance);
        setBalanceStatus("ready");
      })
      .catch(() => {
        if (!controller.signal.aborted) setBalanceStatus("unavailable");
      });
    return () => controller.abort();
  }, [vault.id, vault.stellarPublicKey, balanceRefresh]);

  // Main -> Linked wallet transfer review flow
  const [transferDest, setTransferDest] = useState("");
  const [transferAmountNgn, setTransferAmountNgn] = useState(10000);
  const [reviewingTransfer, setReviewingTransfer] = useState(false);
  const [transferState, setTransferState] = useState<
    "idle" | "pending" | "success" | "failed"
  >("idle");
  const [transferMessage, setTransferMessage] = useState<string | null>(null);

  // Notification preferences
  const [notifPrefs, setNotifPrefs] = useState({
    approvals: true,
    dueBills: true,
    shortfalls: true,
    receipts: true,
    security: true,
  });

  useEffect(() => {
    try {
      const savedTz = window.localStorage.getItem("payeven_timezone");
      if (savedTz) setTimezone(savedTz);
      const savedPasskey = window.localStorage.getItem("payeven_passkey_enrolled");
      if (savedPasskey === "1") setPasskeyEnrolled(true);
      const savedNotifs = window.localStorage.getItem("payeven_notif_prefs");
      if (savedNotifs) setNotifPrefs(JSON.parse(savedNotifs));
    } catch {
      // Ignore storage errors
    }
  }, []);

  function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    try {
      window.localStorage.setItem("payeven_timezone", timezone);
    } catch {
      // Ignore
    }
    onNotify(`Saved profile preferences (${timezone}).`);
  }

  async function handleEnrollPasskey() {
    setPasskeyStatus(null);
    if (
      typeof window === "undefined" ||
      typeof window.PublicKeyCredential === "undefined"
    ) {
      setPasskeyStatus(
        "This browser does not support WebAuthn passkeys. Try Chrome, Edge, Safari, or a mobile device."
      );
      return;
    }
    try {
      const available =
        await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
      if (!available) {
        setPasskeyStatus(
          "No biometric/device authenticator detected on this device. You can still sign in with email and password."
        );
        return;
      }
      const challenge = new Uint8Array(32);
      window.crypto.getRandomValues(challenge);
      const userId = new TextEncoder().encode(authUser?.id || vault.id);
      await navigator.credentials.create({
        publicKey: {
          challenge,
          rp: { name: "PayEven" },
          user: {
            id: userId,
            name: authUser?.email || "demo@payeven.app",
            displayName: authUser?.name || vault.displayName,
          },
          pubKeyCredParams: [{ alg: -7, type: "public-key" }],
          authenticatorSelection: {
            authenticatorAttachment: "platform",
            userVerification: "required",
          },
          timeout: 45_000,
        },
      });
      setPasskeyEnrolled(true);
      window.localStorage.setItem("payeven_passkey_enrolled", "1");
      setPasskeyStatus("Passkey enrolled on this device (local preview).");
      onNotify("Device passkey enrolled.");
    } catch (err) {
      setPasskeyStatus(
        err instanceof Error
          ? `Passkey setup canceled or unavailable: ${err.message}`
          : "Passkey setup did not complete."
      );
    }
  }

  async function runWalletAction(action: "create" | "faucet") {
    setWalletBusy(action);
    try {
      if (action === "create") {
        await onCreateFreshWallet();
        setRecoveryOpen(true);
        onNotify("Wallet created. Back it up, then request testnet XLM.");
      } else {
        const result = await payfairApi.requestTestnetFunds(vault.id);
        setWalletBalance(result.balance);
        setBalanceStatus("ready");
        onNotify(result.status === "pending" ? "Friendbot accepted the request. Refresh the Stellar balance shortly."
          : result.status === "already-funded" ? "This Testnet address is already funded."
          : "Testnet XLM confirmed on Stellar.");
      }
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Unable to complete the wallet request.");
    } finally {
      setWalletBusy(null);
    }
  }

  function handleToggleNotif(key: keyof typeof notifPrefs) {
    setNotifPrefs((previous) => {
      const next = { ...previous, [key]: !previous[key] };
      try {
        window.localStorage.setItem("payeven_notif_prefs", JSON.stringify(next));
      } catch {
        // The in-session preference still applies.
      }
      return next;
    });
  }

  function handleReviewTransfer(e: React.FormEvent) {
    e.preventDefault();
    setTransferMessage(null);
    setTransferState("idle");
    if (!/^G[A-Z2-7]{55}$/.test(transferDest.trim())) {
      setTransferState("failed");
      setTransferMessage(
        "Enter a valid 56-character Stellar public address starting with G."
      );
      return;
    }
    if (transferAmountNgn < 1000 || transferAmountNgn > vault.mainBalanceNgn) {
      setTransferState("failed");
      setTransferMessage(
        `Amount must be between ₦1,000 and your available balance (${formatNgn(vault.mainBalanceNgn)}).`
      );
      return;
    }
    setReviewingTransfer(true);
  }

  function handleConfirmTransfer() {
    setTransferState("idle");
    setReviewingTransfer(false);
    setTransferMessage("Preview closed. Wallet transfer signing is still being set up.");
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {/* 1. Personal Details & Timezone */}
      <section className="pe-glass-panel rounded-2xl p-5 sm:p-6">
        <h2 className="text-base font-semibold text-[var(--pe-ink)]">
          Profile &amp; Preferences
        </h2>
        <p className="mt-1 text-xs text-[var(--pe-muted)]">
          Used for due dates, receipts, and Bob&apos;s date and time answers.
        </p>

        <form onSubmit={saveProfile} className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <label htmlFor="profile-name" className="text-xs font-medium">
              Full name
            </label>
            <input
              id="profile-name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 py-2 text-xs outline-none"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="profile-email" className="text-xs font-medium">
              Email address
            </label>
            <input
              id="profile-email"
              value={authUser?.email || "demo@payeven.app"}
              readOnly
              className="rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] px-3 py-2 text-xs text-[var(--pe-muted)] outline-none"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="profile-tz" className="text-xs font-medium">
              Timezone
            </label>
            <select
              id="profile-tz"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className="rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 py-2 text-xs outline-none"
            >
              {TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end">
            <button
              type="submit"
              className="pe-press min-h-11 cursor-pointer rounded-xl bg-[var(--pe-invert-bg)] px-4 text-xs font-semibold text-[var(--pe-invert-ink)]"
            >
              Save profile
            </button>
          </div>
        </form>
      </section>

      {/* 2. Account Security: Passkeys, App PIN & Wallet Backup */}
      <section className="pe-glass-panel rounded-2xl p-5 sm:p-6">
        <h2 className="text-base font-semibold text-[var(--pe-ink)]">
          Account Security
        </h2>
        <p className="mt-1 text-xs text-[var(--pe-muted)]">
          Manage your device passkey, app PIN auto-lock, and encrypted wallet backup.
        </p>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-4 text-xs">
          <div className="flex items-start gap-3">
            <Fingerprint size={20} className="mt-0.5 shrink-0 text-[var(--pe-ink)]" />
            <div>
              <p className="font-semibold text-[var(--pe-ink)]">
                Device Passkey {passkeyEnrolled ? "· Enrolled" : "· Not set up"}
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--pe-muted)]">
                Use fingerprint, Face ID, or Windows Hello to sign in.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleEnrollPasskey()}
            className="pe-press min-h-11 cursor-pointer rounded-xl bg-[var(--pe-invert-bg)] px-4 py-2 text-xs font-semibold text-[var(--pe-invert-ink)]"
          >
            {passkeyEnrolled ? "Re-verify passkey" : "Set up passkey"}
          </button>
        </div>

        {authUser && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-4 text-xs">
            <div>
              <p className="font-semibold text-[var(--pe-ink)]">Google sign-in</p>
              <p className="mt-0.5 text-[var(--pe-muted)]">Connect the Google account for {authUser.email}.</p>
            </div>
            <button
              type="button"
              disabled={googleConnecting}
              onClick={async () => {
                setGoogleConnecting(true);
                try {
                  await startGoogleOAuth("link");
                } catch (error) {
                  setGoogleConnecting(false);
                  onNotify(error instanceof Error ? error.message : "Could not connect Google.");
                }
              }}
              className="pe-press min-h-11 cursor-pointer rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-card)] px-4 py-2 text-xs font-semibold"
            >
              {googleConnecting ? "Opening Google..." : "Connect Google"}
            </button>
          </div>
        )}

        {authUser && (
          <button type="button" onClick={onSignOut}
            className="pe-press mt-4 inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-[var(--pe-border-strong)] px-4 text-sm font-semibold hover:bg-[var(--pe-subtle)]">
            <SignOut size={17} aria-hidden="true" /> Sign out
          </button>
        )}

        {passkeyStatus && (
          <p className="mt-2 text-xs text-[var(--pe-muted)]">{passkeyStatus}</p>
        )}

        {vault.stellarPublicKey && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-4 text-xs">
            <div className="flex items-start gap-3">
              <Wallet size={20} className="mt-0.5 shrink-0 text-[var(--pe-ink)]" />
              <div>
                <p className="font-semibold text-[var(--pe-ink)]">
                  Encrypted Wallet Backup
                </p>
                <p className="mt-0.5 text-[11px] text-[var(--pe-muted)]">
                  Protect your Stellar recovery file with a separate backup passphrase.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setRecoveryOpen(true)}
              className="pe-press cursor-pointer rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-card)] px-3.5 py-2 text-xs font-semibold text-[var(--pe-ink)]"
            >
              Back up wallet
            </button>
          </div>
        )}
        {recoveryOpen && vault.stellarPublicKey && (
          <WalletRecovery vaultId={vault.id} onClose={() => setRecoveryOpen(false)} />
        )}

        <label className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--pe-border)] pt-4 text-sm">
          <span className="inline-flex items-center gap-2"><Key size={15} /> Lock after inactivity</span>
          <select value={authUser?.pinTimeoutMinutes ?? 15} disabled={pinSaving}
            className="rounded-xl border bg-[var(--pe-card-solid)] px-3 py-2"
            onChange={async (event) => {
              setPinSaving(true);
              try {
                await onPinTimeoutChange(Number(event.target.value));
              } catch (error) {
                onNotify(error instanceof Error ? error.message : "Could not save PIN settings.");
              } finally {
                setPinSaving(false);
              }
            }}>
            <option value={15}>15 minutes</option>
            <option value={20}>20 minutes</option>
            <option value={30}>30 minutes</option>
            <option value={60}>60 minutes</option>
            <option value={0}>Only after signing out</option>
          </select>
        </label>
        <PinReset label="Change app PIN" />
      </section>

      {/* 4. Notification Preferences */}
      <section className="pe-glass-panel rounded-2xl p-5 sm:p-6">
        <h2 className="text-base font-semibold text-[var(--pe-ink)]">
          Notifications
        </h2>
        <div className="mt-3 divide-y divide-[var(--pe-border)] text-xs">
          {(
            [
              { key: "approvals", label: "Pending approvals & Bob drafts" },
              { key: "dueBills", label: "Upcoming due bills" },
              { key: "shortfalls", label: "Insufficient funds & priority alerts" },
              { key: "receipts", label: "Payout results & receipts" },
              { key: "security", label: "Wallet, passkey, and security events" },
            ] as const
          ).map((row) => (
            <label
              key={row.key}
              className="flex cursor-pointer items-center justify-between gap-4 py-2.5"
            >
              <span className="text-[var(--pe-ink)]">{row.label}</span>
              <input
                type="checkbox"
                checked={notifPrefs[row.key]}
                onChange={() => handleToggleNotif(row.key)}
              />
            </label>
          ))}
        </div>
      </section>

      {/* 5. Automation, Plan & Appearance */}
      <section className="pe-glass-panel rounded-2xl p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-[var(--pe-ink)]">
              Automation &amp; Safety
            </h2>
            <p className="mt-1 max-w-[52ch] text-xs leading-relaxed text-[var(--pe-muted)]">
              {isTurbo
                ? `Turbo Mode active (signed by ${vault.turboPolicy?.signerName}, cap ${formatNgn(vault.turboPolicy?.maxPerTxNgn ?? 0)} per tx).`
                : "Ask-First is default. PayEven queues each action under Approvals until you confirm."}
            </p>
          </div>

          {isTurbo ? (
            <button
              type="button"
              disabled={busy}
              onClick={onRequestKillSwitch}
              className="pe-press inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl bg-[var(--pe-invert-bg)] px-4 py-2 text-xs font-semibold text-[var(--pe-invert-ink)] disabled:opacity-50"
            >
              <Prohibit size={14} weight="bold" />
              <span>Revoke Turbo</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={onOpenTurboModal}
              className="pe-press inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl bg-[var(--pe-invert-bg)] px-4 py-2 text-xs font-semibold text-[var(--pe-invert-ink)] disabled:opacity-50"
            >
              <Lightning size={14} weight="bold" />
              <span>Sign Turbo Mode</span>
            </button>
          )}
        </div>

        {vault.turboPolicy?.stellarTxHash && (
          <div className="mt-3 text-xs">
            <a
              href={stellarExplorerTxUrl(vault.turboPolicy.stellarTxHash) || "#"}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-mono text-[var(--pe-ink)] underline"
            >
              <span>View Turbo agreement on Stellar Expert</span>
              <ArrowSquareOut size={12} />
            </a>
          </div>
        )}

        <p className="mt-4 border-t border-[var(--pe-border)] pt-4 text-xs text-[var(--pe-muted)]">
          Launch access: AI card drafting, scheduled bills, and budget rebalancing are unlocked without a paid subscription (up to {MAX_SUB_CARDS} prepaid virtual cards).
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onToggleTheme}
            className="pe-press inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-[var(--pe-border-strong)] px-3.5 py-2 text-xs font-medium"
          >
            {theme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
            <span>Switch to {theme === "dark" ? "light" : "dark"} mode</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="pe-press inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-[var(--pe-border-strong)] px-3.5 py-2 text-xs font-medium"
          >
            <Printer size={14} />
            <span>Print statement</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={onRequestResetDemo}
            className="pe-press inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-[var(--pe-border-strong)] px-3.5 py-2 text-xs font-medium disabled:opacity-50"
          >
            <ArrowClockwise size={14} />
            <span>Reset demo vault</span>
          </button>
        </div>
      </section>
    </div>
  );
}
