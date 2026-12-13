"use client";

import "../utilities.css";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { payfairApi } from "../../lib/api";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [stage, setStage] = useState<"request" | "reset" | "done">("request");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const field = "w-full rounded-xl border border-white/20 bg-white/5 p-3";

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (stage === "request") {
        const { required } = await payfairApi.requestEmailCode(email, "reset");
        if (!required) throw new Error("Email password reset is unavailable in this environment.");
        setStage("reset");
      } else {
        if (password !== confirm) throw new Error("Your new passwords do not match.");
        await payfairApi.resetPassword(email, code, password);
        setPassword("");
        setConfirm("");
        setCode("");
        setStage("done");
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-[100dvh] place-items-center bg-[#111114] p-4 text-[#f4f4f6]">
      <section className="w-full max-w-sm space-y-5 rounded-2xl border border-white/15 bg-[#19191e] p-6">
        <h1 className="text-xl font-semibold">Reset your PayEven password</h1>
        {stage === "done" ? <p role="status">Password reset. Sign in with your new password.</p> : (
          <form className="space-y-4" onSubmit={submit}>
            <label className="block space-y-1">Email
              <input className={field} type="email" autoComplete="email" required readOnly={stage === "reset"}
                value={email} onChange={(event) => setEmail(event.target.value)} />
            </label>
            {stage === "reset" && <>
              <p role="status" className="text-sm text-zinc-300">If the email matches an eligible account, a code will arrive shortly. Google accounts use Google recovery.</p>
              <label className="block space-y-1">Six-digit code
                <input className={field} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required
                  value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))} />
              </label>
              <label className="block space-y-1">New password
                <input className={field} type="password" autoComplete="new-password" minLength={6} maxLength={128} required
                  value={password} onChange={(event) => setPassword(event.target.value)} />
              </label>
              <label className="block space-y-1">Confirm new password
                <input className={field} type="password" autoComplete="new-password" minLength={6} maxLength={128} required
                  value={confirm} onChange={(event) => setConfirm(event.target.value)} />
              </label>
              <button type="button" disabled={busy} className="text-sm underline" onClick={() => { setStage("request"); setCode(""); }}>
                Request a new code
              </button>
            </>}
            {error && <p role="alert" className="text-sm text-red-200">{error}</p>}
            <button disabled={busy} className="w-full rounded-xl bg-white p-3 font-semibold text-zinc-900 disabled:opacity-60">
              {busy ? "Please wait…" : stage === "request" ? "Send reset code" : "Set new password"}
            </button>
          </form>
        )}
        <Link href="/login" className="text-sm underline">Back to sign in</Link>
      </section>
    </main>
  );
}
