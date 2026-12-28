"use client";

import { useStartupDelay } from "@/lib/useStartupDelay";

import { startGoogleOAuth } from "../../lib/googleOAuth";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { memo, useEffect, useRef, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { ApiRequestError, getSavedAuthToken, payfairApi, prepareHostedApi } from "@/lib/api";
import s from "./OgletAuthPage.module.css";

interface OgletAuthPageProps {
  mode: "login" | "signup";
}

const INK = "#15121c";
const EYE_WHITE = "#fff";
const TONGUE = "#ff6b8a";

function polar(f: (a: number) => number, N = 60): string {
  const P: [number, number][] = [];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const r = f(a);
    P.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  let d = `M${P[0][0].toFixed(1)} ${P[0][1].toFixed(1)}`;
  for (let i = 0; i < N; i++) {
    const p0 = P[(i - 1 + N) % N];
    const p1 = P[i];
    const p2 = P[(i + 1) % N];
    const p3 = P[(i + 2) % N];
    d +=
      `C${(p1[0] + (p2[0] - p0[0]) / 6).toFixed(1)} ${(p1[1] + (p2[1] - p0[1]) / 6).toFixed(1)} ` +
      `${(p2[0] - (p3[0] - p1[0]) / 6).toFixed(1)} ${(p2[1] - (p3[1] - p1[1]) / 6).toFixed(1)} ` +
      `${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d + "Z";
}

type EyeSpec = readonly [x: number, y: number, r: number];
export interface BotSpec {
  id: string;
  className: string;
  viewBox: string;
  rot: number;
  color: string;
  body: string;
  eyes: readonly EyeSpec[];
  mouth: readonly [x: number, y: number, w: number];
}

const BOTS: readonly BotSpec[] = [
  {
    id: "cookie",
    className: s.botCookie,
    viewBox: "-105 -105 210 210",
    rot: 12,
    color: "#f2b705",
    body: polar((a) => 80 * (1 + 0.075 * Math.pow(Math.abs(Math.cos(a * 6)), 0.6)) - 6),
    eyes: [
      [-18, -4, 21],
      [26, -12, 18],
    ],
    mouth: [4, 34, 19],
  },
  {
    id: "bean",
    className: s.botBean,
    viewBox: "-75 -165 150 330",
    rot: -12,
    color: "#2b4bdb",
    body: "M-50 -95 A50 50 0 0 1 50 -95 L50 95 A50 50 0 0 1 -50 95Z",
    eyes: [
      [-18, -36, 17],
      [18, -40, 17],
    ],
    mouth: [0, 0, 14],
  },
  {
    id: "sun",
    className: s.botSun,
    viewBox: "-85 -85 170 170",
    rot: 0,
    color: "#2f9e57",
    body: polar((a) => 52 + 14 * Math.pow(Math.max(0, Math.cos(a * 5 + Math.PI / 2)), 3) * 1.4 - 4, 80),
    eyes: [[0, -2, 20]],
    mouth: [0, 26, 9],
  },
  {
    id: "wobble",
    className: s.botWobble,
    viewBox: "-115 -115 230 230",
    rot: 14,
    color: "#f49ac1",
    body: polar((a) => 88 * (1 + 0.07 * Math.sin(a * 4 + 0.5) + 0.05 * Math.sin(a * 7))),
    eyes: [
      [-14, -14, 18],
      [26, -18, 15],
    ],
    mouth: [8, 22, 14],
  },
  {
    id: "pebble",
    className: s.botPebble,
    viewBox: "-155 -155 310 310",
    rot: -8,
    color: "#f2542d",
    body: polar((a) => 126 * (1 + 0.06 * Math.sin(a * 2 + 1) + 0.04 * Math.sin(a * 3 + 2))),
    eyes: [
      [-28, -32, 24],
      [26, -40, 24],
    ],
    mouth: [0, 8, 22],
  },
];

const SPARKLES = [
  { left: "14%", top: "44%", r: 8 },
  { left: "84%", top: "48%", r: 7 },
  { left: "26%", top: "14%", r: 7 },
  { left: "73%", top: "18%", r: 8 },
  { left: "30%", top: "82%", r: 6 },
  { left: "72%", top: "80%", r: 7 },
];

const rightEye = (m: BotSpec) => m.eyes[m.eyes.length - 1];
function blushPath(m: BotSpec): string {
  const L = m.eyes[0];
  const R = rightEye(m);
  const bl = (x: number, y: number) => `M${x - 8} ${y + 5}l4 -6M${x - 2} ${y + 5}l4 -6M${x + 4} ${y + 5}l4 -6`;
  return bl(L[0], L[1] + L[2] + 7) + (m.eyes.length > 1 ? bl(R[0], R[1] + R[2] + 7) : "");
}
const SWEAT_PATH = "M0 0 C-6 9 -5 15 0 15 C5 15 6 9 0 0Z";
const HEART_PATH = "M0 4C-2 0 -8 -1 -8 4C-8 8 -3 11 0 14C3 11 8 8 8 4C8 -1 2 0 0 4Z";
const happyPath = (r: number) => `M${-r * 0.72} ${r * 0.2} Q0 ${-r * 0.8} ${r * 0.72} ${r * 0.2}`;
const browPath = (r: number) => `M${-r * 0.75} ${-r - 9} Q0 ${-r - 13} ${r * 0.75} ${-r - 9}`;
const starPath = (r: number) => `M0 ${-r}V${r}M${-r} 0H${r}`;

const lineStyle = {
  fill: "none",
  stroke: INK,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_RE = /^[a-zA-Z0-9_]{3,24}$/;
const RESEND_COOLDOWN_SECONDS = 60;

function idleSmile([x, y, width]: BotSpec["mouth"]) {
  return `M${x - width} ${y} Q${x} ${y + width * 0.2125} ${x + width} ${y}Z`;
}

const Characters = memo(function Characters({ layerRef }: { layerRef: React.RefObject<HTMLDivElement | null> }) {
  return (
    <>
      {/* Subtle twinkling sparkles */}
      <div className={s.sparkleLayer} aria-hidden="true">
        {SPARKLES.map((sp, i) => (
          <svg
            key={i}
            width={sp.r * 2 + 4}
            height={sp.r * 2 + 4}
            viewBox={`${-sp.r - 2} ${-sp.r - 2} ${sp.r * 2 + 4} ${sp.r * 2 + 4}`}
            style={{ position: "absolute", left: sp.left, top: sp.top, opacity: 0.35 }}
          >
            <path d={starPath(sp.r)} stroke={INK} strokeWidth={1.6} strokeLinecap="round" />
          </svg>
        ))}
      </div>

      {/* 5 Oglet Bots scattered organically across the full viewport */}
      <div ref={layerRef} className={s.botLayer} aria-hidden="true">
        {BOTS.map((m) => (
          <svg
            key={m.id}
            data-bot={m.id}
            viewBox={m.viewBox}
            className={`${s.bot} ${m.className}`}
          >
            <g data-part="body" transform={`rotate(${m.rot})`}>
              <path d={m.body} fill={m.color} />
              <g data-part="face">
                {m.eyes.map(([x, y, r], k) => {
                  const clip = `oglet-full-eye-${m.id}-${k}`;
                  return (
                    <g key={k} data-part="eye" transform={`translate(${x} ${y})`}>
                      <clipPath id={clip}>
                        <circle data-part="clip" r={r} />
                      </clipPath>
                      <g className={s.blink}>
                      <circle data-part="white" r={r} fill={EYE_WHITE} />
                      <g clipPath={`url(#${clip})`}>
                        <circle data-part="pupil" r={r * 0.52} fill={INK} />
                        <rect data-part="lid" x={-r - 2} y={-r - 2} width={2 * r + 4} height={0} fill={m.color} />
                      </g>
                      </g>
                      <path data-part="happy" d={happyPath(r)} {...lineStyle} strokeWidth={2.6} opacity={0} />
                      <path data-part="brow" d={browPath(r)} {...lineStyle} strokeWidth={2.2} opacity={0} />
                    </g>
                  );
                })}
                <path data-part="mouth" d={idleSmile(m.mouth)} {...lineStyle} strokeWidth={2.2} />
                <path data-part="sweat" d={SWEAT_PATH} {...lineStyle} strokeWidth={1.8} opacity={0} />
                <path data-part="blush" d={blushPath(m)} {...lineStyle} strokeWidth={1.5} opacity={0} />
                <path data-part="heart" d={HEART_PATH} {...lineStyle} strokeWidth={1.8} opacity={0} />
                <ellipse data-part="tongue" rx={m.mouth[2] * 0.45} ry={m.mouth[2] * 0.22} fill={TONGUE} opacity={0} />
              </g>
            </g>
          </svg>
        ))}
      </div>
    </>
  );
});

export function OgletAuthPage({ mode }: OgletAuthPageProps) {
  const router = useRouter();
  const botsLayerRef = useRef<HTMLDivElement>(null);

  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const emailInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorField, setErrorField] = useState<
    "name" | "username" | "email" | "password" | "confirmPassword" | "code" | null
  >(null);
  const [shakeTick, setShakeTick] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const slowStart = useStartupDelay(submitting && mode === "login");
  const [verificationEmail, setVerificationEmail] = useState("");
  const [emailCode, setEmailCode] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resendingCode, setResendingCode] = useState(false);
  const [doneName, setDoneName] = useState<string | null>(null);
  const [passkeyStep, setPasskeyStep] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [passkeyNote, setPasskeyNote] = useState<string | null>(null);

  const reactToInput = useRef(() => {});
  const moodRef = useRef({
    lookX: 640,
    lookY: 400,
    worry: 0,
    joy: 0,
    relief: 0,
    errorKick: 0,
    hopKick: 0,
    shy: 0,
  });

  // Prevent native form navigation while the login bundle is still loading.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  const emailValid = EMAIL_RE.test(email.trim());
  const usernameTrimmed = username.trim();
  const usernameValid = USERNAME_RE.test(usernameTrimmed);
  const verificationStep =
    mode === "signup" && !doneName && !passkeyStep && verificationEmail.length > 0;

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  useEffect(() => {
    if (verificationStep) {
      window.setTimeout(() => codeInput.current?.focus(), 60);
    }
  }, [verificationStep]);

  useEffect(() => {
    moodRef.current.relief = emailValid && !errorMsg && !doneName ? 1 : 0;
    if (emailValid) moodRef.current.worry = 0;
    reactToInput.current();
  }, [emailValid, errorMsg, doneName]);

  useEffect(() => {
    if (!getSavedAuthToken()) {
      prepareHostedApi();
      return;
    }
    let active = true;
    payfairApi
      .authMe()
      .then(() => {
        if (active) router.replace("/dashboard");
      })
      .catch(() => {
        // Not signed in
      });
    return () => {
      active = false;
    };
  }, [router]);

  // Fetch only the dashboard code while the user types. Account data still waits for the PIN.
  const dashboardRequested = useRef(false);
  function prepareDashboard() {
    if (mode !== "login" || dashboardRequested.current) return;
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (connection?.saveData || connection?.effectiveType?.endsWith("2g")) return;
    dashboardRequested.current = true;
    router.prefetch("/dashboard");
    // DashboardEntry loads the workspace after the PIN screen is ready.
  }

  // The form and idle faces work before the optional reaction code arrives.
  useEffect(() => {
    const layer = botsLayerRef.current;
    if (!layer || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let disposed = false;
    let loading = false;
    let stop: (() => void) | undefined;
    moodRef.current.lookX = window.innerWidth / 2;
    moodRef.current.lookY = window.innerHeight / 2;

    async function loadMotion() {
      if (loading || disposed || !layer) return;
      loading = true;
      try {
        const { startMotion } = await import("./authMotion");
        if (disposed) return;
        detach();
        stop = startMotion(layer, BOTS, moodRef, reactToInput);
      } catch {
        // A slow or interrupted animation download must never block login.
        loading = false;
      }
    }
    function pointer(event: PointerEvent) {
      moodRef.current.lookX = event.clientX;
      moodRef.current.lookY = event.clientY;
      void loadMotion();
    }
    function detach() {
      window.removeEventListener("pointermove", pointer);
      window.removeEventListener("pointerdown", pointer);
    }
    reactToInput.current = () => { void loadMotion(); };
    window.addEventListener("pointermove", pointer, { passive: true });
    window.addEventListener("pointerdown", pointer, { passive: true });
    return () => {
      disposed = true;
      detach();
      stop?.();
      reactToInput.current = () => {};
    };
  }, []);

  function focusInputTarget(el: HTMLElement, isPassword = false) {
    const r = el.getBoundingClientRect();
    moodRef.current.lookX = r.left + r.width / 2;
    moodRef.current.lookY = r.top + r.height / 2;
    moodRef.current.shy = isPassword ? 1 : 0;
    reactToInput.current();
  }

  function triggerError(
    msg: string,
    field: "name" | "username" | "email" | "password" | "confirmPassword" | "code" | null = null
  ) {
    setErrorMsg(msg);
    setErrorField(field);
    setStatusMsg(null);
    setShakeTick((n) => n + 1);
    moodRef.current.worry = 1;
    moodRef.current.errorKick += 1;
    reactToInput.current();
  }

  function handleCodeChange(raw: string) {
    const cleaned = raw.replace(/\D/g, "").slice(0, 6);
    setEmailCode(cleaned);
    setErrorMsg(null);
    setErrorField(null);
    moodRef.current.worry = 0;
  }

  function handleCodePaste(e: React.ClipboardEvent<HTMLInputElement>) {
    e.preventDefault();
    const pasted = e.clipboardData.getData("text");
    handleCodeChange(pasted);
  }

  async function handleResendCode() {
    if (!verificationEmail || resendCooldown > 0 || resendingCode || submitting) return;
    setResendingCode(true);
    setErrorMsg(null);
    setErrorField(null);
    setStatusMsg(null);
    try {
      await payfairApi.requestEmailCode(verificationEmail, "signup");
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
      setStatusMsg(`We sent a new 6-digit code to ${verificationEmail}.`);
      codeInput.current?.focus();
    } catch (err) {
      triggerError(
        err instanceof Error ? err.message : "Could not resend verification code. Try again.",
        "code"
      );
    } finally {
      setResendingCode(false);
    }
  }

  function handleChangeEmail() {
    if (submitting || resendingCode) return;
    setVerificationEmail("");
    setEmailCode("");
    setResendCooldown(0);
    setErrorMsg(null);
    setErrorField(null);
    setStatusMsg(null);
    window.setTimeout(() => emailInput.current?.focus(), 60);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting || googleBusy || resendingCode) return;
    moodRef.current.shy = 0;
    reactToInput.current();

    // Read what the browser actually filled, even during hydration or autofill.
    const submittedEmail = (verificationStep ? verificationEmail : emailInput.current?.value ?? email).trim();
    const submittedPassword = verificationStep ? password : passwordInput.current?.value ?? password;
    const submittedUsername = username.trim();

    if (mode === "signup" && !verificationStep) {
      if (name.trim().length < 2) {
        triggerError("Enter your name first (at least 2 characters).", "name");
        return;
      }
      if (!USERNAME_RE.test(submittedUsername)) {
        triggerError("Username must be 3–24 letters, digits, or underscores.", "username");
        return;
      }
    }
    if (!EMAIL_RE.test(submittedEmail)) {
      triggerError("Enter a valid email address.", "email");
      return;
    }
    if (submittedPassword.length < 6) {
      triggerError("Password must be at least 6 characters.", "password");
      return;
    }
    if (mode === "signup" && !verificationStep && confirmPassword !== submittedPassword) {
      triggerError("Passwords do not match.", "confirmPassword");
      return;
    }
    if (verificationStep && emailCode.length !== 6) {
      triggerError("Enter the 6-digit verification code from your email.", "code");
      return;
    }

    setErrorMsg(null);
    setErrorField(null);
    setStatusMsg(null);
    moodRef.current.worry = 0;
    setSubmitting(true);
    prepareDashboard();

    try {
      if (mode === "signup" && !verificationStep) {
        try {
          await payfairApi.authLogin({ email: submittedEmail, password: submittedPassword });
          router.replace("/dashboard");
          return;
        } catch (error) {
          if (!(error instanceof ApiRequestError && error.status === 404)) throw error;
        }
        const { required } = await payfairApi.requestEmailCode(submittedEmail, "signup");
        if (required) {
          setVerificationEmail(submittedEmail.toLowerCase());
          setEmailCode("");
          setResendCooldown(RESEND_COOLDOWN_SECONDS);
          setStatusMsg(`We sent a 6-digit code to ${submittedEmail}.`);
          return;
        }
      }
      const signupPayload = {
        name: name.trim(),
        username: submittedUsername,
        email: submittedEmail,
        password: submittedPassword,
        code: verificationStep ? emailCode : undefined,
      };
      const session =
        mode === "signup"
          ? await payfairApi.authSignup(signupPayload)
          : await payfairApi.authLogin({
              email: submittedEmail,
              password: submittedPassword,
            });

      if (mode === "login") {
        router.replace("/dashboard");
        return;
      }

      const firstName = session.user.name.split(" ")[0] || "friend";
      setDoneName(firstName);
      moodRef.current.joy = 1;
      moodRef.current.hopKick += 1;
      window.setTimeout(() => setPasskeyStep(true), 380);
    } catch (err) {
      triggerError(
        err instanceof Error ? err.message : "Could not sign in.",
        verificationStep ? "code" : null
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSignupPasskey() {
    setPasskeyNote(null);
    setPasskeyBusy(true);
    try {
      if (
        typeof window !== "undefined" &&
        typeof window.PublicKeyCredential !== "undefined" &&
        (await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())
      ) {
        const challenge = new Uint8Array(32);
        window.crypto.getRandomValues(challenge);
        await navigator.credentials.create({
          publicKey: {
            challenge,
            rp: { name: "PayEven" },
            user: {
              id: new TextEncoder().encode(email.trim()),
              name: email.trim(),
              displayName: name.trim() || "PayEven Member",
            },
            pubKeyCredParams: [{ alg: -7, type: "public-key" }],
            authenticatorSelection: {
              authenticatorAttachment: "platform",
              userVerification: "required",
            },
            timeout: 45_000,
          },
        });
        window.localStorage.setItem("payeven_passkey_enrolled", "1");
        router.push("/dashboard");
      } else {
        setPasskeyNote(
          "No device biometric authenticator detected here. Click Skip for now to continue and set up a passkey later in Security Settings."
        );
      }
    } catch {
      setPasskeyNote(
        "Passkey prompt was dismissed. You can retry or click Skip for now."
      );
    } finally {
      setPasskeyBusy(false);
    }
  }

  async function handleGoogleSignIn() {
    setErrorMsg(null);
    setGoogleBusy(true);
    try {
      await startGoogleOAuth("signin");
    } catch (error) {
      setGoogleBusy(false);
      triggerError(error instanceof Error ? error.message : "Could not start Google sign-in. Please try again.");
    }
  }

  const passwordsMatch = password.length >= 6 && confirmPassword === password;
  const passwordMismatch = confirmPassword.length > 0 && confirmPassword !== password;

  const strengthPct = Math.min(100, Math.round((password.length / 8) * 100));
  const strengthColor = password.length < 6 ? "var(--weak)" : "var(--ok)";
  const strengthLabel =
    password.length === 0
      ? "Not entered"
      : password.length < 6
        ? "Too short (minimum 6 characters)"
        : password.length < 10
          ? "Good"
          : "Strong";

  const heading = doneName
    ? `You're in, ${doneName}!`
    : verificationStep
      ? "Verify your email"
      : mode === "signup"
        ? "Join PayEven"
        : "Welcome back";

  return (
    <div className={s.viewport}>
      <header className={s.topBar}>
        <a href="/">&larr; PayEven</a>
        <Link prefetch={false} href={mode === "login" ? "/signup" : "/login"}>
          {mode === "login" ? "Sign up" : "Sign in"}
        </Link>
      </header>

      <Characters layerRef={botsLayerRef} />

      {/* Centered Native Form (clean card on laptop, edge-to-edge native on phone) */}
      <main id="main-content" className={s.formCard}>
        <h1 className={s.title}>{heading}</h1>

        {passkeyStep ? (
          <div className={s.passkeyCard}>
            <p className={s.passkeyCopy}>
              <strong>Recommended:</strong> Protect your account with a device passkey (fingerprint, Face ID, or Windows Hello). You can also set this up later in Security Settings.
            </p>
            {passkeyNote && (
              <p role="status" className={s.errorMsg}>
                {passkeyNote}
              </p>
            )}
            <button
              type="button"
              disabled={passkeyBusy}
              onClick={() => void handleSignupPasskey()}
              className={s.submitBtn}
            >
              <span>{passkeyBusy ? "Checking device..." : "Set up passkey"}</span>
            </button>
            <button
              type="button"
              onClick={() => router.push("/dashboard")}
              className={s.secondaryBtn}
            >
              Skip for now
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className={s.form} aria-busy={!ready || submitting} noValidate>
            {verificationStep ? (
              <>
                <div className={s.verifyBanner}>
                  Enter the 6-digit code sent to <strong>{verificationEmail}</strong>. Codes expire in 10 minutes.
                </div>

                <div className={s.fieldGroup}>
                  <label htmlFor="signup-email-code" className={s.label}>
                    6-digit verification code
                  </label>
                  <div
                    key={`code-${shakeTick}`}
                    className={`${s.inputBox} ${errorField === "code" ? s.shake : ""}`}
                    data-state={errorField === "code" ? "error" : ""}
                  >
                    <input disabled={!ready}
                      id="signup-email-code"
                      ref={codeInput}
                      type="text"
                      autoComplete="one-time-code"
                      inputMode="numeric"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      value={emailCode}
                      aria-describedby="signup-code-hint"
                      aria-invalid={errorField === "code"}
                      onFocus={(e) => focusInputTarget(e.currentTarget)}
                      onPaste={handleCodePaste}
                      onChange={(event) => handleCodeChange(event.target.value)}
                      placeholder="000000"
                      className={`${s.input} ${s.codeInput}`}
                    />
                  </div>
                  <p id="signup-code-hint" className={s.fieldHint}>
                    You can paste the 6-digit code directly from your email.
                  </p>
                </div>

                <div className={s.verifyActions}>
                  <button
                    type="button"
                    disabled={submitting || resendingCode || resendCooldown > 0}
                    className={s.textLinkBtn}
                    onClick={() => void handleResendCode()}
                  >
                    {resendingCode
                      ? "Sending code..."
                      : resendCooldown > 0
                        ? `Resend code in ${resendCooldown}s`
                        : "Resend code"}
                  </button>
                  <button
                    type="button"
                    disabled={submitting || resendingCode}
                    className={s.textLinkBtn}
                    onClick={handleChangeEmail}
                  >
                    Change email
                  </button>
                </div>
              </>
            ) : (
              <>
                {mode === "signup" && (
                  <>
                    <div className={s.fieldGroup}>
                      <label htmlFor="auth-name" className={s.label}>
                        Full name
                      </label>
                      <div
                        key={`name-${shakeTick}`}
                        className={`${s.inputBox} ${errorField === "name" ? s.shake : ""}`}
                        data-state={errorField === "name" ? "error" : ""}
                      >
                        <input disabled={!ready}
                          id="auth-name"
                          type="text"
                          autoComplete="name"
                          required
                          value={name}
                          aria-invalid={errorField === "name"}
                          onFocus={(e) => focusInputTarget(e.currentTarget)}
                          onChange={(e) => {
                            setName(e.target.value);
                            setErrorMsg(null);
                            setErrorField(null);
                            moodRef.current.worry = 0;
                          }}
                          placeholder="Your full name"
                          className={s.input}
                        />
                      </div>
                    </div>

                    <div className={s.fieldGroup}>
                      <label htmlFor="auth-username" className={s.label}>
                        Username
                      </label>
                      <div
                        key={`username-${shakeTick}`}
                        className={`${s.inputBox} ${errorField === "username" ? s.shake : ""}`}
                        data-state={
                          errorField === "username" ||
                          (usernameTrimmed.length > 0 && !usernameValid)
                            ? "error"
                            : ""
                        }
                      >
                        <input disabled={!ready}
                          id="auth-username"
                          type="text"
                          autoComplete="username"
                          autoCapitalize="none"
                          spellCheck={false}
                          minLength={3}
                          maxLength={24}
                          pattern="[A-Za-z0-9_]{3,24}"
                          required
                          value={username}
                          aria-describedby="auth-username-hint"
                          aria-invalid={
                            errorField === "username" ||
                            (usernameTrimmed.length > 0 && !usernameValid)
                          }
                          onFocus={(e) => focusInputTarget(e.currentTarget)}
                          onChange={(e) => {
                            setUsername(e.target.value.replace(/\s+/g, ""));
                            setErrorMsg(null);
                            setErrorField(null);
                            moodRef.current.worry = 0;
                          }}
                          placeholder="e.g. ada_payeven"
                          className={s.input}
                        />
                        {usernameValid && (
                          <span className={s.check} aria-label="Valid username">
                            ✓
                          </span>
                        )}
                      </div>
                      <p id="auth-username-hint" className={s.fieldHint}>
                        3–24 letters, digits, or underscores.
                      </p>
                    </div>
                  </>
                )}

                <div className={s.fieldGroup}>
                  <label htmlFor="auth-email" className={s.label}>
                    Email
                  </label>
                  <div
                    key={mode === "login" ? "email" : `email-${shakeTick}`}
                    className={`${s.inputBox} ${errorField === "email" || (errorMsg && !emailValid && !errorField) ? s.shake : ""}`}
                    data-state={errorField === "email" || (errorMsg && !emailValid && !errorField) ? "error" : ""}
                  >
                    <input disabled={!ready}
                      id="auth-email"
                      ref={emailInput}
                      type="email"
                      autoComplete="email"
                      required
                      value={mode === "login" ? undefined : email}
                      aria-invalid={errorField === "email"}
                      onFocus={(e) => { focusInputTarget(e.currentTarget); prepareDashboard(); }}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        setErrorMsg(null);
                        setErrorField(null);
                        moodRef.current.worry = 0;
                      }}
                      placeholder="you@email.com"
                      className={s.input}
                    />
                    {emailValid && (
                      <span className={s.check} aria-label="Valid email">
                        ✓
                      </span>
                    )}
                  </div>
                </div>

                <div className={s.fieldGroup}>
                  <label htmlFor="auth-password" className={s.label}>
                    Password
                  </label>
                  <div
                    key={mode === "login" ? "password" : `pw-${shakeTick}`}
                    className={`${s.inputBox} ${errorField === "password" || (errorMsg && emailValid && !errorField) ? s.shake : ""}`}
                    data-state={errorField === "password" || (errorMsg && emailValid && !errorField) ? "error" : ""}
                  >
                    <input disabled={!ready}
                      id="auth-password"
                      ref={passwordInput}
                      type={showPassword ? "text" : "password"}
                      autoComplete={mode === "signup" ? "new-password" : "current-password"}
                      required
                      value={mode === "login" ? undefined : password}
                      aria-invalid={errorField === "password"}
                      onFocus={(e) => { focusInputTarget(e.currentTarget, true); prepareDashboard(); }}
                      onBlur={() => {
                        moodRef.current.shy = 0;
                        reactToInput.current();
                      }}
                      onChange={(e) => {
                        if (mode === "signup") setPassword(e.target.value);
                        setErrorMsg(null);
                        setErrorField(null);
                        moodRef.current.worry = 0;
                      }}
                      placeholder={mode === "signup" ? "6+ characters" : "Enter password"}
                      className={s.input}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className={s.eyeBtn}
                    >
                      {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>

                  {mode === "signup" && (
                    <>
                      <div
                        className={s.meter}
                        role="progressbar"
                        aria-label="Password strength"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={strengthPct}
                        aria-valuetext={strengthLabel}
                      >
                        <div
                          className={s.strength}
                          style={{ width: `${strengthPct}%`, backgroundColor: strengthColor }}
                        />
                      </div>
                      <div className={s.strengthMeta}>
                        <span>Password strength</span>
                        <span>{strengthLabel}</span>
                      </div>
                    </>
                  )}
                </div>

                {mode === "signup" && (
                  <div className={s.fieldGroup}>
                    <label htmlFor="auth-confirm-password" className={s.label}>
                      Confirm password
                    </label>
                    <div
                      key={`cpw-${shakeTick}`}
                      className={`${s.inputBox} ${errorField === "confirmPassword" ? s.shake : ""}`}
                      data-state={
                        passwordMismatch || errorField === "confirmPassword" ? "error" : ""
                      }
                    >
                      <input disabled={!ready}
                        id="auth-confirm-password"
                        type={showConfirmPassword ? "text" : "password"}
                        autoComplete="new-password"
                        required
                        value={confirmPassword}
                        aria-invalid={passwordMismatch || errorField === "confirmPassword"}
                        onFocus={(e) => focusInputTarget(e.currentTarget, true)}
                        onBlur={() => {
                          moodRef.current.shy = 0;
                          reactToInput.current();
                        }}
                        onChange={(e) => {
                          setConfirmPassword(e.target.value);
                          setErrorMsg(null);
                          setErrorField(null);
                          moodRef.current.worry = 0;
                        }}
                        placeholder="Re-enter password"
                        className={s.input}
                      />
                      {passwordsMatch && (
                        <span className={s.check} aria-label="Passwords match">
                          ✓
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((v) => !v)}
                        aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
                        className={s.eyeBtn}
                      >
                        {showConfirmPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}

            {slowStart && (
              <p role="status" className={s.statusMsg}>
                Connecting to PayEven… This can take up to a minute.
              </p>
            )}
            {statusMsg && !errorMsg && (
              <p role="status" className={s.statusMsg}>
                {statusMsg}
              </p>
            )}
            {errorMsg && (
              <p role="alert" className={s.errorMsg}>
                {errorMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={
                !ready || submitting ||
                Boolean(doneName) ||
                (verificationStep && emailCode.length !== 6)
              }
              data-done={doneName ? "true" : "false"}
              className={s.submitBtn}
            >
              {submitting && <span className={s.spinner} aria-hidden="true" />}
              <span>
                {doneName
                  ? mode === "signup"
                    ? "Welcome aboard"
                    : "Welcome back"
                  : submitting
                    ? verificationStep
                      ? "Verifying..."
                      : mode === "signup"
                        ? "Creating..."
                        : "Signing in..."
                    : verificationStep
                      ? "Verify and create account"
                      : mode === "signup"
                        ? "Create account"
                        : "Sign in"}
              </span>
            </button>

            {mode === "login" && (
              <Link prefetch={false} href="/forgot-password" className={s.forgotLink}>
                Forgot password?
              </Link>
            )}
          </form>
        )}

        {!passkeyStep && !verificationStep && (
          <>
            <div className={s.divider} role="separator">
              <span>or</span>
            </div>
            <button
              type="button"
              disabled={!ready || submitting || googleBusy || Boolean(doneName)}
              onClick={handleGoogleSignIn}
              className={s.googleBtn}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.96-1.07 7.95-2.91l-3.87-3c-1.07.72-2.45 1.15-4.08 1.15-3.14 0-5.8-2.12-6.75-4.97H1.25v3.1A12 12 0 0 0 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.25 14.27a7.21 7.21 0 0 1 0-4.54v-3.1H1.25a12 12 0 0 0 0 10.74l4-3.1Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.76c1.76 0 3.35.61 4.6 1.8l3.45-3.45C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.25 6.63l4 3.1c.95-2.85 3.61-4.97 6.75-4.97Z"
                />
              </svg>
              <span>
                {googleBusy
                  ? "Redirecting to Google..."
                  : mode === "signup"
                    ? "Sign up with Google"
                    : "Continue with Google"}
              </span>
            </button>
          </>
        )}

        <p className={s.switchRow}>
          {mode === "login" ? (
            <>
              New to PayEven? <Link prefetch={false} href="/signup">Sign up</Link>
            </>
          ) : (
            <>
              Already a member? <Link prefetch={false} href="/login">Log in</Link>
            </>
          )}
          {" · "}<a href="/privacy.html">Privacy policy</a>
        </p>
      </main>
    </div>
  );
}
