"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent } from "react";
import { Eye, EyeOff } from "lucide-react";
import { payfairApi } from "../../lib/api";
import s from "../../components/oglet/OgletAuthPage.module.css";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESEND_COOLDOWN_SECONDS = 60;

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [stage, setStage] = useState<"request" | "reset" | "done">("request");
  const [error, setError] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const codeInputRef = useRef<HTMLInputElement>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);

  const emailTrimmed = email.trim();
  const emailValid = EMAIL_RE.test(emailTrimmed);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  useEffect(() => {
    if (stage === "reset") {
      window.setTimeout(() => codeInputRef.current?.focus(), 60);
    }
  }, [stage]);

  function handleCodeChange(raw: string) {
    setCode(raw.replace(/\D/g, "").slice(0, 6));
    setError("");
  }

  function handleCodePaste(event: ClipboardEvent<HTMLInputElement>) {
    event.preventDefault();
    handleCodeChange(event.clipboardData.getData("text"));
  }

  async function handleResend() {
    if (busy || resending || cooldown > 0 || !emailValid) return;
    setResending(true);
    setError("");
    setStatusMsg("");
    try {
      const { required } = await payfairApi.requestEmailCode(emailTrimmed, "reset");
      if (!required) throw new Error("Email password reset is unavailable in this environment.");
      setCooldown(RESEND_COOLDOWN_SECONDS);
      setStatusMsg(`If ${emailTrimmed} matches an eligible account, a new code is on its way.`);
      codeInputRef.current?.focus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not resend reset code. Try again.");
    } finally {
      setResending(false);
    }
  }

  function handleChangeEmail() {
    if (busy || resending) return;
    setStage("request");
    setCode("");
    setError("");
    setStatusMsg("");
    setCooldown(0);
    window.setTimeout(() => emailInputRef.current?.focus(), 60);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || resending) return;
    setError("");
    setStatusMsg("");

    if (!emailValid) {
      setError("Enter a valid email address.");
      return;
    }

    if (stage === "reset") {
      if (code.length !== 6) {
        setError("Enter the 6-digit code from your email.");
        return;
      }
      if (password.length < 6) {
        setError("New password must be at least 6 characters.");
        return;
      }
      if (password !== confirm) {
        setError("Your new passwords do not match.");
        return;
      }
    }

    setBusy(true);
    try {
      if (stage === "request") {
        const { required } = await payfairApi.requestEmailCode(emailTrimmed, "reset");
        if (!required) throw new Error("Email password reset is unavailable in this environment.");
        setStage("reset");
        setCooldown(RESEND_COOLDOWN_SECONDS);
        setStatusMsg("If this email matches an eligible account, a 6-digit code will arrive shortly. Google accounts use Google recovery.");
      } else {
        await payfairApi.resetPassword(emailTrimmed, code, password);
        setPassword("");
        setConfirm("");
        setCode("");
        setStage("done");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const heading =
    stage === "done"
      ? "Password updated"
      : stage === "reset"
        ? "Enter reset code"
        : "Reset password";

  const subtitle =
    stage === "done"
      ? "You can now sign in with your new password."
      : stage === "reset"
        ? `Check ${emailTrimmed} for your 6-digit verification code.`
        : "Enter your PayEven email and we’ll send you a 6-digit reset code.";

  return (
    <div className={s.viewport}>
      <header className={s.topBar}>
        <a href="/">&larr; PayEven</a>
        <Link prefetch={false} href="/login">
          Sign in
        </Link>
      </header>

      <main id="main-content" className={s.formCard}>
        <h1 className={s.title}>{heading}</h1>
        <p className={s.subtitle}>{subtitle}</p>

        {stage === "done" ? (
          <div className={s.form}>
            <p role="status" className={s.statusMsg}>
              Your password has been reset.
            </p>
            <Link href="/login" className={s.submitBtn} style={{ textDecoration: "none" }}>
              Back to sign in
            </Link>
          </div>
        ) : (
          <form className={s.form} onSubmit={submit} noValidate>
            {stage === "request" ? (
              <div className={s.fieldGroup}>
                <label htmlFor="reset-email" className={s.label}>
                  Email
                </label>
                <div className={s.inputBox} data-state={error && !emailValid ? "error" : ""}>
                  <input
                    id="reset-email"
                    ref={emailInputRef}
                    className={s.input}
                    type="email"
                    autoComplete="email"
                    required
                    placeholder="you@email.com"
                    value={email}
                    onChange={(event) => {
                      setEmail(event.target.value);
                      setError("");
                    }}
                  />
                  {emailValid && (
                    <span className={s.check} aria-label="Valid email">
                      ✓
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <>
                <div className={s.verifyBanner}>
                  Resetting password for <strong>{emailTrimmed}</strong>.
                </div>

                <div className={s.fieldGroup}>
                  <label htmlFor="reset-code" className={s.label}>
                    6-digit code
                  </label>
                  <div className={s.inputBox}>
                    <input
                      id="reset-code"
                      ref={codeInputRef}
                      className={`${s.input} ${s.codeInput}`}
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      required
                      placeholder="000000"
                      value={code}
                      onPaste={handleCodePaste}
                      onChange={(event) => handleCodeChange(event.target.value)}
                    />
                  </div>
                </div>

                <div className={s.fieldGroup}>
                  <label htmlFor="reset-password" className={s.label}>
                    New password
                  </label>
                  <div className={s.inputBox}>
                    <input
                      id="reset-password"
                      className={s.input}
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      minLength={6}
                      maxLength={128}
                      required
                      placeholder="6+ characters"
                      value={password}
                      onChange={(event) => {
                        setPassword(event.target.value);
                        setError("");
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? "Hide new password" : "Show new password"}
                      className={s.eyeBtn}
                    >
                      {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </div>

                <div className={s.fieldGroup}>
                  <label htmlFor="reset-confirm" className={s.label}>
                    Confirm new password
                  </label>
                  <div
                    className={s.inputBox}
                    data-state={confirm.length > 0 && confirm !== password ? "error" : ""}
                  >
                    <input
                      id="reset-confirm"
                      className={s.input}
                      type={showConfirm ? "text" : "password"}
                      autoComplete="new-password"
                      minLength={6}
                      maxLength={128}
                      required
                      placeholder="Re-enter new password"
                      value={confirm}
                      onChange={(event) => {
                        setConfirm(event.target.value);
                        setError("");
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirm((v) => !v)}
                      aria-label={showConfirm ? "Hide confirm password" : "Show confirm password"}
                      className={s.eyeBtn}
                    >
                      {showConfirm ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </div>

                <div className={s.verifyActions}>
                  <button
                    type="button"
                    disabled={busy || resending || cooldown > 0}
                    className={s.textLinkBtn}
                    onClick={() => void handleResend()}
                  >
                    {resending
                      ? "Sending code..."
                      : cooldown > 0
                        ? `Resend code in ${cooldown}s`
                        : "Resend code"}
                  </button>
                  <button
                    type="button"
                    disabled={busy || resending}
                    className={s.textLinkBtn}
                    onClick={handleChangeEmail}
                  >
                    Change email
                  </button>
                </div>
              </>
            )}

            {statusMsg && !error && (
              <p role="status" className={s.statusMsg}>
                {statusMsg}
              </p>
            )}
            {error && (
              <p role="alert" className={s.errorMsg}>
                {error}
              </p>
            )}

            <button type="submit" disabled={busy || resending} className={s.submitBtn}>
              {busy && <span className={s.spinner} aria-hidden="true" />}
              <span>
                {busy
                  ? "Please wait…"
                  : stage === "request"
                    ? "Send reset code"
                    : "Set new password"}
              </span>
            </button>
          </form>
        )}

        <p className={s.switchRow}>
          Remembered your password? <Link prefetch={false} href="/login">Back to sign in</Link>
        </p>
      </main>
    </div>
  );
}
