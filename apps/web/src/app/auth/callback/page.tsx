"use client";

import "../../utilities.css";
import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { payfairApi } from "../../../lib/api";

export default function GoogleCallback() {
  const router = useRouter();
  const attempted = useRef(false);
  const [error, setError] = useState("");
  const [linking, setLinking] = useState(false);
  const [pendingLink, setPendingLink] = useState<{ code: string; verifier: string } | null>(null);
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [linked, setLinked] = useState(false);

  useEffect(() => {
    if (attempted.current) return;
    attempted.current = true;
    const code = new URLSearchParams(window.location.search).get("code");
    let verifier: string | null;
    let linkingAccount: boolean;
    window.history.replaceState(null, "", "/auth/callback");
    try {
      verifier = sessionStorage.getItem("payeven_google_verifier");
      linkingAccount = sessionStorage.getItem("payeven_google_intent") === "link";
      sessionStorage.removeItem("payeven_google_verifier");
      sessionStorage.removeItem("payeven_google_intent");
    } catch {
      setError("Allow site storage and start Google sign-in again.");
      return;
    }
    setLinking(linkingAccount);
    if (!code || !verifier) {
      setError(linkingAccount
        ? "Google did not finish connecting. Start again from Settings."
        : "Google sign-in did not finish. Start again from the sign-in page.");
      return;
    }
    if (linkingAccount) {
      setPendingLink({ code, verifier });
      return;
    }
    router.prefetch("/dashboard");
    void payfairApi.exchangeGoogle(code, verifier)
      .then(() => router.replace("/dashboard"))
      .catch((error: unknown) => setError(error instanceof Error ? error.message : "Google sign-in failed."));
  }, [router]);

  async function confirmLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pendingLink || saving) return;
    setSaving(true);
    setError("");
    try {
      await payfairApi.linkGoogle(pendingLink.code, pendingLink.verifier, password);
      setLinked(true);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not connect Google. Start again from Settings.");
    } finally {
      setPassword("");
      setPendingLink(null);
      setSaving(false);
    }
  }

  return (
    <main id="main-content" className="grid min-h-[100dvh] place-items-center p-6">
      <div className="w-full max-w-sm space-y-4 text-center">
        {pendingLink ? (
          <form onSubmit={confirmLink} className="pe-glass-panel space-y-4 rounded-2xl p-6 text-left">
            <h1 className="text-xl font-semibold">Connect Google</h1>
            <p className="text-sm text-[var(--pe-muted)]">Enter your current PayEven password to connect Google to this account.</p>
            <label className="block text-sm">
              PayEven password
              <input type="password" autoComplete="current-password" required maxLength={128} value={password}
                onChange={event => setPassword(event.target.value)}
                className="mt-2 block w-full rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-card-solid)] px-3 py-2" />
            </label>
            <button type="submit" disabled={saving} className="rounded-xl bg-[var(--pe-invert-bg)] px-4 py-2 text-sm font-semibold text-[var(--pe-invert-ink)]">
              {saving ? "Connecting..." : "Connect Google"}
            </button>
          </form>
        ) : (
          <p role={error ? "alert" : "status"}>
            {error || (linked ? "Google is connected. You can now use it to sign in to your existing PayEven account." : "Finishing Google sign-in…")}
          </p>
        )}
        {(error || linked || pendingLink) && (
          linking
            ? <Link href="/dashboard?tab=settings" className="underline">Back to Settings</Link>
            : <Link href="/login" className="underline">Back to sign in</Link>
        )}
      </div>
    </main>
  );
}
