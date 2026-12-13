"use client";

import { useStartupDelay } from "@/lib/useStartupDelay";

import { startGoogleOAuth } from "../../lib/googleOAuth";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { memo, useEffect, useRef, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { getSavedAuthToken, payfairApi, prepareHostedApi } from "@/lib/api";
import s from "./OgletAuthPage.module.css";

interface OgletAuthPageProps {
  mode: "login" | "signup";
}

const INK = "#15121c";
const INK_RGB = "21,18,28";
const EYE_WHITE = "#fff";
const TONGUE = "#ff6b8a";

function polar(f: (a: number) => number, N = 96): string {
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
interface BotSpec {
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
    body: polar((a) => 52 + 14 * Math.pow(Math.max(0, Math.cos(a * 5 + Math.PI / 2)), 3) * 1.4 - 4, 120),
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
const sweatAt = (m: BotSpec): [number, number] => {
  const R = rightEye(m);
  return [R[0] + R[2] + 8, R[1] - R[2] - 4];
};
const heartAt = (m: BotSpec): [number, number] => [m.mouth[0] + m.mouth[2] + 16, m.mouth[1] - 6];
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

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, u: number) => a + (b - a) * u;

interface Spring {
  x: number;
  v: number;
  k: number;
  c: number;
}
const spring = (k: number, c: number): Spring => ({ x: 0, v: 0, k, c });
const step = (sp: Spring, target: number, dt: number) => {
  sp.v += (sp.k * (target - sp.x) - sp.c * sp.v) * dt;
  sp.x += sp.v * dt;
};

const lineStyle = {
  fill: "none",
  stroke: INK,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
            <g data-part="body">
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
                <path data-part="mouth" {...lineStyle} strokeWidth={2.2} />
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
  const [email, setEmail] = useState("");
  const emailInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [shakeTick, setShakeTick] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const slowStart = useStartupDelay(submitting && mode === "login");
  const [verificationEmail, setVerificationEmail] = useState("");
  const [emailCode, setEmailCode] = useState("");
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

  const emailValid = EMAIL_RE.test(email.trim());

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
    dashboardRequested.current = true;
    router.prefetch("/dashboard");
    void import("../DashboardClient").catch(() => { dashboardRequested.current = false; });
  }

  // Batch layout reads before SVG writes and skip invisible characters.
  useEffect(() => {
    const layer = botsLayerRef.current;
    if (!layer) return;

    moodRef.current.lookX = window.innerWidth / 2;
    moodRef.current.lookY = window.innerHeight / 2;

    const one = <E extends Element>(part: string, scope: ParentNode) =>
      scope.querySelector<E>(`[data-part="${part}"]`)!;

    function attr(el: Element, name: string, value: string) {
      if (el.getAttribute(name) !== value) el.setAttribute(name, value);
    }
    const rigs = BOTS.map((m) => {
      const svg = layer.querySelector<SVGSVGElement>(`[data-bot="${m.id}"]`)!;
      const bodyG = one<SVGGElement>("body", svg);
      return {
        m,
        svg,
        bodyG,
        face: one<SVGGElement>("face", svg),
        eyes: [...svg.querySelectorAll<SVGGElement>('[data-part="eye"]')].map((eg, k) => ({
          x: m.eyes[k][0],
          y: m.eyes[k][1],
          r: m.eyes[k][2],
          white: one<SVGCircleElement>("white", eg),
          clip: one<SVGCircleElement>("clip", eg),
          pupil: one<SVGCircleElement>("pupil", eg),
          lid: one<SVGRectElement>("lid", eg),
          happy: one<SVGPathElement>("happy", eg),
          brow: one<SVGPathElement>("brow", eg),
          px: 0,
          py: 0,
          vx: 0,
          vy: 0,
        })),
        mouth: one<SVGPathElement>("mouth", svg),
        sweat: one<SVGPathElement>("sweat", svg),
        blush: one<SVGPathElement>("blush", svg),
        heart: one<SVGPathElement>("heart", svg),
        tongue: one<SVGEllipseElement>("tongue", svg),
        sweatAt: sweatAt(m),
        heartAt: heartAt(m),
        hop: spring(230, 14),
        lean: spring(70, 13),
        shake: spring(300, 10),
        sq: spring(360, 17),
        turnX: spring(80, 14),
        turnY: spring(80, 14),
      };
    });

    const worrySp = spring(140, 20);
    const joySp = spring(260, 30);
    const reliefSp = spring(90, 17);
    const look = [window.innerWidth / 2, window.innerHeight / 2];
    let lastErrorKick = 0;
    let lastHopKick = 0;
    let lastTime: number | null = null;
    let raf = 0;

    let activeUntil = 0;
    let bounds: DOMRect[] | undefined;
    const react = () => {
      if (reduced) return;
      activeUntil = performance.now() + 1050;
      if (!raf) {
        lastTime = null;
        raf = requestAnimationFrame(tick);
      }
    };
    const resize = () => {
      bounds = undefined;
      react();
    };
    const onPointerMove = (e: PointerEvent) => {
      moodRef.current.lookX = e.clientX;
      moodRef.current.lookY = e.clientY;
      react();
    };
    window.addEventListener("pointermove", onPointerMove, { passive: true });

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const mobile = window.matchMedia("(pointer: coarse), (max-width: 899px)");
    const tick = (now: number) => {
      if (!reduced && lastTime !== null && mobile.matches && now - lastTime * 1000 < 30) {
        raf = requestAnimationFrame(tick);
        return;
      }
      const T = now / 1000;
      const dt = lastTime === null ? 1 / 60 : Math.min(0.05, T - lastTime);
      lastTime = T;
      const M = moodRef.current;

      look[0] += (M.lookX - look[0]) * Math.min(1, dt * 9);
      look[1] += (M.lookY - look[1]) * Math.min(1, dt * 9);

      step(worrySp, M.worry, dt);
      step(joySp, M.joy, dt);
      step(reliefSp, M.relief, dt);

      const er = clamp(worrySp.x, 0, 1.2);
      const jy = clamp(joySp.x, 0, 1.2);
      const okk = clamp(reliefSp.x, 0, 1.2);

      const didError = M.errorKick !== lastErrorKick;
      const didHop = M.hopKick !== lastHopKick;
      lastErrorKick = M.errorKick;
      lastHopKick = M.hopKick;

      const rects = bounds ??= rigs.map(c => c.svg.getBoundingClientRect());
      rigs.forEach((c, ci) => {
        const rect = rects[ci];
        if (!rect.width || !rect.height || rect.bottom < 0 || rect.top > window.innerHeight) return;
        const m = c.m;
        if (didError) {
          c.shake.v += (ci % 2 ? -1 : 1) * 260;
          c.sq.v -= 7;
        }
        if (didHop) {
          c.hop.v -= 420;
          c.sq.v -= 10;
        }

        step(c.hop, 0, dt);
        step(c.shake, 0, dt);
        step(c.sq, 0, dt);

        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const dx = look[0] - cx;
        const dy = look[1] - cy;

        step(c.lean, clamp(dx / 380, -1, 1) * 6, dt);

        const stretch = clamp(-c.hop.v / 1800, -0.12, 0.14) + c.sq.x * 0.012;
        const sx = (1 - stretch * 0.6);
        const sy = (1 + stretch) * (1 - er * 0.04);

        attr(c.bodyG,
          "transform",
          `translate(0 ${(c.hop.x * 0.06).toFixed(2)}) rotate(${(m.rot + c.lean.x + c.shake.x * 0.06).toFixed(2)}) scale(${sx.toFixed(4)},${sy.toFixed(4)})`
        );

        const ang = (-m.rot * Math.PI) / 180;
        const rx0 = dx * Math.cos(ang) - dy * Math.sin(ang);
        const ry0 = dx * Math.sin(ang) + dy * Math.cos(ang);
        const dd = Math.hypot(rx0, ry0) || 1;
        step(c.turnX, (rx0 / dd) * 7, dt);
        step(c.turnY, (ry0 / dd) * 5, dt);
        attr(c.face, "transform", `translate(${c.turnX.x.toFixed(2)} ${c.turnY.x.toFixed(2)})`);

        c.eyes.forEach((e, k) => {
          const d = Math.hypot(rx0, ry0) || 1;
          const reach = e.r * 0.42;
          const tx = M.shy ? 0 : (rx0 / d) * reach * Math.min(1, d / 90);
          const ty = M.shy ? -reach * 0.85 : (ry0 / d) * reach * Math.min(1, d / 90);

          e.vx += (140 * (tx - e.px) - 8.5 * e.vx) * dt + c.shake.v * 0.0012;
          e.vy += (140 * (ty - e.py) - 8.5 * e.vy) * dt + c.hop.v * 0.0016;
          e.px += e.vx * dt;
          e.py += e.vy * dt;
          const pr2 = Math.hypot(e.px, e.py);
          if (pr2 > reach * 1.15) {
            e.px *= (reach * 1.15) / pr2;
            e.py *= (reach * 1.15) / pr2;
          }

          const pupR = e.r * (0.52 - 0.12 * er + 0.04 * okk);
          attr(e.pupil, "cx", e.px.toFixed(2));
          attr(e.pupil, "cy", e.py.toFixed(2));
          attr(e.pupil, "r", pupR.toFixed(2));

          const lidH = Math.max(er * 0.3, M.shy * 0.35);
          attr(e.lid, "height", ((2 * e.r + 4) * lidH).toFixed(2));

          const hj = clamp(jy);
          [e.white, e.pupil, e.lid].forEach((z) => attr(z, "opacity", (1 - hj).toFixed(3)));
          attr(e.happy, "opacity", hj.toFixed(3));
          const big = 1 + er * 0.1;
          attr(e.white, "r", String(e.r * big));
          attr(e.clip, "r", String(e.r * big + 1.5));
          const side = c.eyes.length === 1 ? 0 : k === 0 ? 1 : -1;
          attr(e.brow, "opacity", clamp(er).toFixed(3));
          attr(e.brow, "transform", `translate(0 ${(-3 * er).toFixed(2)}) rotate(${(side * -18 * er).toFixed(2)})`);
        });

        const sw = now >= activeUntil ? 1 : (T * 0.9 + ci * 0.3) % 1;
        attr(c.sweat, "transform", `translate(${c.sweatAt[0]} ${(c.sweatAt[1] + sw * 14).toFixed(1)})`);
        attr(c.sweat, "opacity", (clamp(er) * (1 - sw)).toFixed(3));
        attr(c.blush, "opacity", (clamp(jy) * 0.9).toFixed(3));
        const hf = now >= activeUntil ? 1 : (T * 0.7 + ci * 0.37) % 1;
        attr(c.heart,
          "transform",
          `translate(${(c.heartAt[0] + Math.sin(hf * 6) * 3).toFixed(1)} ${(c.heartAt[1] - hf * 22).toFixed(1)}) scale(${(0.8 + 0.3 * hf).toFixed(2)})`
        );
        attr(c.heart, "opacity", (clamp(jy) * Math.sin(Math.PI * hf)).toFixed(3));

        const [mx, my, mw] = m.mouth;
        const smVal = lerp(0.25, -0.85, clamp(er)) * (1 - Math.max(okk * 0.7, jy)) + Math.max(okk * 0.55, jy);
        const op = clamp(jy);
        const w = mw * (1 + 0.15 * jy - 0.15 * er);
        const cy1 = my + w * 0.85 * smVal + op * w * 0.5;
        const cy2 = my + op * w * 0.25;
        attr(c.mouth,
          "d",
          `M${(mx - w).toFixed(1)} ${my} Q${mx} ${cy1.toFixed(1)} ${(mx + w).toFixed(1)} ${my} Q${mx} ${cy2.toFixed(1)} ${(mx - w).toFixed(1)} ${my}Z`
        );
        attr(c.mouth, "fill", `rgba(${INK_RGB},${op.toFixed(3)})`);
        attr(c.tongue, "cx", String(mx));
        attr(c.tongue, "cy", (my + w * 0.6 * op).toFixed(1));
        attr(c.tongue, "opacity", (op * 0.9).toFixed(3));
        attr(c.tongue, "rx", (w * 0.45 * op).toFixed(2));
      });

      raf = !reduced && now < activeUntil ? requestAnimationFrame(tick) : 0;
    };

    // CSS handles breathing and blinking. Only run the spring simulation for reactions.
    reactToInput.current = react;
    window.addEventListener("resize", resize);
    window.addEventListener("pointerdown", onPointerMove, { passive: true });
    raf = requestAnimationFrame(tick);

    return () => {
      reactToInput.current = () => {};
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointerdown", onPointerMove);
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onPointerMove);
    };
  }, []);

  function focusInputTarget(el: HTMLElement, isPassword = false) {
    const r = el.getBoundingClientRect();
    moodRef.current.lookX = r.left + r.width / 2;
    moodRef.current.lookY = r.top + r.height / 2;
    moodRef.current.shy = isPassword ? 1 : 0;
    reactToInput.current();
  }

  function triggerError(msg: string) {
    setErrorMsg(msg);
    setShakeTick((n) => n + 1);
    moodRef.current.worry = 1;
    moodRef.current.errorKick += 1;
    reactToInput.current();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    moodRef.current.shy = 0;
    reactToInput.current();

    // Read what the browser actually filled, even during hydration or autofill.
    const submittedEmail = (emailInput.current?.value ?? email).trim();
    const submittedPassword = passwordInput.current?.value ?? password;
    if (mode === "signup" && name.trim().length < 2) {
      triggerError("Enter your name first");
      return;
    }
    if (!EMAIL_RE.test(submittedEmail)) {
      triggerError("Enter a valid email address");
      return;
    }
    if (submittedPassword.length < 6) {
      triggerError("Password must be at least 6 characters");
      return;
    }
    if (mode === "signup" && confirmPassword !== submittedPassword) {
      triggerError("Passwords do not match");
      return;
    }

    setErrorMsg(null);
    moodRef.current.worry = 0;
    setSubmitting(true);
    prepareDashboard();

    try {
      if (mode === "signup" && verificationEmail !== email.trim().toLowerCase()) {
        const { required } = await payfairApi.requestEmailCode(email.trim(), "signup");
        if (required) {
          setVerificationEmail(email.trim().toLowerCase());
          setEmailCode("");
          return;
        }
      }
      const session =
        mode === "signup"
          ? await payfairApi.authSignup({
              name: name.trim(),
              email: submittedEmail,
              password: submittedPassword,
              code: verificationEmail === email.trim().toLowerCase() ? emailCode : undefined,
            })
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
      triggerError(err instanceof Error ? err.message : "Could not sign in.");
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

  const heading = doneName
    ? `You're in, ${doneName}!`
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

        <form onSubmit={handleSubmit} className={s.form} noValidate>
          {mode === "signup" && (
            <div className={s.fieldGroup}>
              <label htmlFor="auth-name" className={s.label}>
                Name
              </label>
              <div className={s.inputBox}>
                <input
                  id="auth-name"
                  type="text"
                  autoComplete="name"
                  value={name}
                  onFocus={(e) => focusInputTarget(e.currentTarget)}
                  onChange={(e) => {
                    setName(e.target.value);
                    setErrorMsg(null);
                    moodRef.current.worry = 0;
                  }}
                  placeholder="Your name"
                  className={s.input}
                />
              </div>
            </div>
          )}

          <div className={s.fieldGroup}>
            <label htmlFor="auth-email" className={s.label}>
              Email
            </label>
            <div
              key={mode === "login" ? "email" : `email-${shakeTick}`}
              className={`${s.inputBox} ${errorMsg && !emailValid ? s.shake : ""}`}
              data-state={errorMsg && !emailValid ? "error" : ""}
            >
              <input
                id="auth-email"
                ref={emailInput}
                type="email"
                autoComplete="email"
                value={mode === "login" ? undefined : email}
                onFocus={(e) => focusInputTarget(e.currentTarget)}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setErrorMsg(null);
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
              className={`${s.inputBox} ${errorMsg && emailValid ? s.shake : ""}`}
              data-state={errorMsg && emailValid ? "error" : ""}
            >
              <input
                id="auth-password"
                ref={passwordInput}
                type={showPassword ? "text" : "password"}
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
                value={mode === "login" ? undefined : password}
                onFocus={(e) => { focusInputTarget(e.currentTarget, true); prepareDashboard(); }}
                onBlur={() => {
                  moodRef.current.shy = 0;
                  reactToInput.current();
                }}
                onChange={(e) => {
                  if (mode === "signup") setPassword(e.target.value);
                  setErrorMsg(null);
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
              <div className={s.meter} aria-hidden="true">
                <div
                  className={s.strength}
                  style={{ width: `${strengthPct}%`, backgroundColor: strengthColor }}
                />
              </div>
            )}
          </div>

          {mode === "signup" && (
            <div className={s.fieldGroup}>
              <label htmlFor="auth-confirm-password" className={s.label}>
                Confirm password
              </label>
              <div
                key={`cpw-${shakeTick}`}
                className={`${s.inputBox} ${errorMsg === "Passwords do not match" ? s.shake : ""}`}
                data-state={
                  passwordMismatch || errorMsg === "Passwords do not match" ? "error" : ""
                }
              >
                <input
                  id="auth-confirm-password"
                  type={showConfirmPassword ? "text" : "password"}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onFocus={(e) => focusInputTarget(e.currentTarget, true)}
                  onBlur={() => {
                    moodRef.current.shy = 0;
                    reactToInput.current();
                  }}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    setErrorMsg(null);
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

          {mode === "signup" && !doneName && verificationEmail === email.trim().toLowerCase() && (
            <div className={s.field}>
              <label htmlFor="signup-email-code">Email verification code</label>
              <div className={s.inputBox}>
                <input id="signup-email-code" autoComplete="one-time-code" inputMode="numeric"
                  maxLength={6} value={emailCode} onChange={(event) => setEmailCode(event.target.value.replace(/\D/g, ""))}
                  className={s.input} placeholder="6-digit code" />
              </div>
              <small>Check your email. Codes expire after 10 minutes.</small>
              <button type="button" disabled={submitting} className="text-sm underline"
                onClick={() => { setVerificationEmail(""); setEmailCode(""); }}>
                Request a new code
              </button>
            </div>
          )}
          {slowStart && <p role="status">Connecting to PayEven… This can take up to a minute.</p>}
          {errorMsg && (
            <p role="alert" className={s.errorMsg}>
              {errorMsg}
            </p>
          )}

          {passkeyStep ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 8 }}>
              <p style={{ fontSize: 13, lineHeight: 1.5, color: "#4f4b46", textAlign: "center" }}>
                <strong>Recommended:</strong> Protect your vault with a device passkey (fingerprint, Face ID, or Windows Hello). You can always set this up later in Security Settings.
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
                style={{
                  background: "transparent",
                  border: "1px solid rgba(20,18,24,0.18)",
                  borderRadius: 14,
                  padding: "11px 16px",
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: "pointer",
                  color: "#141218",
                }}
              >
                Skip for now
              </button>
            </div>
          ) : (
            <button
              type="submit"
              disabled={submitting || Boolean(doneName)}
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
                    ? mode === "signup"
                      ? "Creating..."
                      : "Signing in..."
                    : mode === "signup"
                      ? verificationEmail ? "Verify and create account" : "Create account"
                      : "Sign in"}
              </span>
            </button>
          )}
          {mode === "login" && <Link prefetch={false} href="/forgot-password">Forgot password?</Link>}
        </form>

        {!passkeyStep && (
          <>
            <div className={s.divider} role="separator">
              <span>or</span>
            </div>
            <button
              type="button"
              disabled={submitting || googleBusy || Boolean(doneName)}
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
        </p>
      </main>
    </div>
  );
}
