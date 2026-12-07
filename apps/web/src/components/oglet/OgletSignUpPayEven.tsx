"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLayoutEffect, useRef } from "react";
import s from "./OgletSignUpPayEven.module.css";

const NAME = "Adaeze";
const EMAIL_TYPO = "adaeze@payeven";
const EMAIL_FIX = ".ng";
const PASSWORD_LENGTH = 9;
const PASSWORD_DOT = "•";

const COPY = {
  time: "9:41",
  title: "Join PayEven",
  titleDone: `You're in, ${NAME}!`,
  subtitle: "The crew guards every card",
  subtitleError: "Uh-oh, the crew spotted a typo",
  subtitleDone: "Your Stellar Vault is ready",
  nameLabel: "Name",
  namePlaceholder: "Your name",
  emailLabel: "Email",
  emailPlaceholder: "you@payeven.ng",
  check: "✓",
  error: "Hmm, that email is missing a domain",
  passwordLabel: "Password",
  passwordPlaceholder: "8+ characters",
  button: "Create vault",
  buttonLoading: "Provisioning",
  buttonDone: "Vault ready",
  member: "Already have a vault?",
  login: "Sign in",
};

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

type Eye = readonly [x: number, y: number, r: number];
interface Member {
  id: string;
  layer: "back" | "front";
  x: number;
  y: number;
  rot: number;
  color: string;
  body: string;
  eyes: readonly Eye[];
  mouth: readonly [x: number, y: number, w: number];
  delay: number;
}

const CREW: readonly Member[] = [
  {
    id: "cookie",
    layer: "back",
    x: 68,
    y: 150,
    rot: 14,
    color: "#f2b705",
    body: polar((a) => 80 * (1 + 0.075 * Math.pow(Math.abs(Math.cos(a * 6)), 0.6)) - 6),
    eyes: [
      [-6, 4, 22],
      [42, -6, 19],
    ],
    mouth: [20, 42, 20],
    delay: 0.15,
  },
  {
    id: "bean",
    layer: "back",
    x: 340,
    y: 150,
    rot: -12,
    color: "#2b4bdb",
    body: "M-50 -95 A50 50 0 0 1 50 -95 L50 95 A50 50 0 0 1 -50 95Z",
    eyes: [
      [-18, -40, 17],
      [18, -44, 17],
    ],
    mouth: [0, -4, 14],
    delay: 0.3,
  },
  {
    id: "sun",
    layer: "back",
    x: 206,
    y: 178,
    rot: 0,
    color: "#2f9e57",
    body: polar((a) => 50 + 14 * Math.pow(Math.max(0, Math.cos(a * 5 + Math.PI / 2)), 3) * 1.4 - 4, 120),
    eyes: [[0, 0, 20]],
    mouth: [0, 26, 9],
    delay: 0.45,
  },
  {
    id: "wobble",
    layer: "front",
    x: 34,
    y: 820,
    rot: 18,
    color: "#f49ac1",
    body: polar((a) => 88 * (1 + 0.07 * Math.sin(a * 4 + 0.5) + 0.05 * Math.sin(a * 7))),
    eyes: [
      [-10, -6, 18],
      [30, -10, 15],
    ],
    mouth: [12, 34, 14],
    delay: 0.6,
  },
  {
    id: "pebble",
    layer: "front",
    x: 350,
    y: 870,
    rot: -8,
    color: "#f2542d",
    body: polar((a) => 128 * (1 + 0.06 * Math.sin(a * 2 + 1) + 0.04 * Math.sin(a * 3 + 2))),
    eyes: [
      [-52, -70, 24],
      [2, -78, 24],
    ],
    mouth: [-24, -30, 22],
    delay: 0.75,
  },
];

const STARS: readonly (readonly [number, number, number])[] = [
  [110, 250, 9],
  [300, 268, 7],
  [372, 330, 8],
  [24, 420, 6],
  [384, 470, 7],
  [60, 600, 7],
];

const rightEye = (m: Member) => m.eyes[m.eyes.length - 1];
const sweatAt = (m: Member): [number, number] => {
  const R = rightEye(m);
  return [R[0] + R[2] + 8, R[1] - R[2] - 4];
};
const heartAt = (m: Member): [number, number] => [m.mouth[0] + m.mouth[2] + 16, m.mouth[1] - 6];
function blushPath(m: Member): string {
  const L = m.eyes[0];
  const R = rightEye(m);
  const bl = (x: number, y: number) => `M${x - 9} ${y + 5}l4 -6M${x - 2} ${y + 5}l4 -6M${x + 5} ${y + 5}l4 -6`;
  return bl(L[0], L[1] + L[2] + 8) + (m.eyes.length > 1 ? bl(R[0], R[1] + R[2] + 8) : "");
}
const SWEAT_PATH = "M0 0 C-6 9 -5 15 0 15 C5 15 6 9 0 0Z";
const HEART_PATH = "M0 4C-2 0 -8 -1 -8 4C-8 8 -3 11 0 14C3 11 8 8 8 4C8 -1 2 0 0 4Z";
const happyPath = (r: number) => `M${-r * 0.72} ${r * 0.2} Q0 ${-r * 0.8} ${r * 0.72} ${r * 0.2}`;
const browPath = (r: number) => `M${-r * 0.75} ${-r - 9} Q0 ${-r - 13} ${r * 0.75} ${-r - 9}`;
const starPath = (r: number) => `M0 ${-r}V${r}M${-r} 0H${r}`;

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
const eio = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
const seg = (t: number, a: number, b: number) => eio(clamp((t - a) / (b - a)));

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

const LOOP = 18;
const TAPS: readonly (readonly [number, number, number])[] = [
  [1.4, 200, 400],
  [2.7, 200, 486],
  [4.4, 200, 677],
  [6.3, 300, 486],
  [7.2, 200, 588],
  [8.7, 200, 677],
];
const AT = {
  error: 4.55,
  errorEnd: 6.6,
  fixed: 6.9,
  loading: 8.85,
  done: 9.8,
  title: 9.9,
  doneEnd: 17.2,
  fadeOut: 17.4,
};
const HOPS = [9.8, 10.45, 11.1];
const PRESSES = [4.45, 8.75];

const lineStyle = {
  fill: "none",
  stroke: INK,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

function Character({ member: m }: { member: Member }) {
  return (
    <g data-member={m.id}>
      <path d={m.body} fill={m.color} />
      <g data-part="face">
        {m.eyes.map(([x, y, r], k) => {
          const clip = `oglet-eye-${m.id}-${k}`;
          return (
            <g key={k} data-part="eye" transform={`translate(${x} ${y})`}>
              <clipPath id={clip}>
                <circle data-part="clip" r={r} />
              </clipPath>
              <circle data-part="white" r={r} fill={EYE_WHITE} />
              <g clipPath={`url(#${clip})`}>
                <circle data-part="pupil" r={r * 0.52} fill={INK} />
                <rect data-part="lid" x={-r - 2} y={-r - 2} width={2 * r + 4} height={0} fill={m.color} />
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
  );
}

const BACK = CREW.filter((m) => m.layer === "back");
const FRONT = CREW.filter((m) => m.layer === "front");

export function OgletSignUpPayEven() {
  const router = useRouter();
  const stageRef = useRef<HTMLDivElement>(null);
  const phoneRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    const root = phoneRef.current;
    if (!stage || !root) return;

    const fit = () => {
      stage.style.setProperty("--scale", String(Math.min(window.innerWidth / 500, window.innerHeight / 1080)));
    };
    fit();
    window.addEventListener("resize", fit);

    const one = <E extends Element>(part: string, scope: ParentNode = root) =>
      scope.querySelector<E>(`[data-part="${part}"]`)!;
    const all = <E extends Element>(part: string) => [...root.querySelectorAll<E>(`[data-part="${part}"]`)];

    const fields = all<HTMLElement>("field");
    const placeholders = fields.map((f) => one<HTMLElement>("placeholder", f));
    const values = fields.map((f) => one<HTMLElement>("value", f));
    const carets = fields.map((f) => one<HTMLElement>("caret", f));
    const check = one<HTMLElement>("check");
    const error = one<HTMLElement>("error");
    const strength = one<HTMLElement>("strength");
    const button = one<HTMLElement>("button");
    const label = one<HTMLElement>("button-label");
    const spinner = one<SVGSVGElement>("spinner");
    const title = one<HTMLElement>("title");
    const subtitle = one<HTMLElement>("subtitle");
    const tap = one<HTMLElement>("tap");
    const stars = all<SVGGElement>("star");

    const rigs = CREW.map((m) => {
      const g = root.querySelector<SVGGElement>(`[data-member="${m.id}"]`)!;
      return {
        m,
        root: g,
        face: one<SVGGElement>("face", g),
        eyes: [...g.querySelectorAll<SVGGElement>('[data-part="eye"]')].map((eg, k) => ({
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
        mouth: one<SVGPathElement>("mouth", g),
        sweat: one<SVGPathElement>("sweat", g),
        blush: one<SVGPathElement>("blush", g),
        heart: one<SVGPathElement>("heart", g),
        tongue: one<SVGEllipseElement>("tongue", g),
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

    const worry = spring(140, 20);
    const joy = spring(260, 30);
    const relief = spring(90, 17);
    let start: number | null = null;
    let last: number | null = null;
    let prev: number | null = null;
    const look = [200, 420];

    const caretAt = (i: number): [number, number] => {
      const k = carets[i].getBoundingClientRect();
      const p = root.getBoundingClientRect();
      const sc = p.width / 400;
      return [(k.left - p.left) / sc, (k.top - p.top) / sc + 10];
    };

    const draw = (now: number) => {
      const T = now / 1000;
      if (start === null) start = T;
      const dt = last === null ? 1 / 60 : Math.min(0.05, T - last);
      last = T;
      const t = (T - start) % LOOP;

      const n = Math.floor(clamp((t - 1.6) / 0.7) * NAME.length);
      const e1 = Math.floor(clamp((t - 2.9) / 1.1) * EMAIL_TYPO.length);
      const e2 = Math.floor(clamp((t - 6.5) / 0.4) * EMAIL_FIX.length);
      const eStr = EMAIL_TYPO.slice(0, e1) + EMAIL_FIX.slice(0, e2);
      const pDots = Math.floor(clamp((t - 7.4) / 1.0) * PASSWORD_LENGTH);
      const focus =
        t >= 1.4 && t < 2.7 ? 0 : t >= 2.7 && t < 4.4 ? 1 : t >= 6.3 && t < 7.2 ? 1 : t >= 7.2 && t < 8.7 ? 2 : -1;
      const err = t >= AT.error && t < AT.errorEnd;
      const errK = clamp((t - AT.error) / 0.15) * (1 - clamp((t - 6.4) / 0.3));
      const valid = t >= AT.fixed;
      const load = t >= AT.loading && t < AT.done;
      const done = t >= AT.done && t < AT.doneEnd;

      values[0].textContent = NAME.slice(0, n);
      placeholders[0].hidden = !!n;
      values[1].textContent = eStr;
      placeholders[1].hidden = !!eStr;
      values[2].textContent = PASSWORD_DOT.repeat(pDots);
      placeholders[2].hidden = !!pDots;

      const blinkC = Math.floor(T * 2) % 2;
      [0, 1, 2].forEach((i) => {
        carets[i].style.opacity = String(focus === i ? blinkC : 0);
        fields[i].dataset.state = i === 1 && err ? "error" : focus === i ? "focus" : "";
      });
      const shakeU = clamp((t - AT.error) / 0.55);
      fields[1].style.transform = `translateX(${(Math.sin(shakeU * Math.PI * 5) * 8 * (1 - shakeU)).toFixed(2)}px)`;
      error.style.opacity = String(errK);
      check.style.opacity = valid ? "1" : "0";
      check.style.transform = `scale(${valid ? 1 : 0.5})`;
      strength.style.width = (pDots / PASSWORD_LENGTH) * 100 + "%";
      strength.dataset.level = pDots < 4 ? "weak" : "strong";
      const pr = Math.max(0, 1 - Math.min(Math.abs(t - PRESSES[0]), Math.abs(t - PRESSES[1])) / 0.12);
      button.style.transform = `scale(${1 - 0.05 * pr})`;
      spinner.dataset.on = String(load);
      spinner.style.transform = `rotate(${T * 540}deg)`;
      label.textContent = done ? COPY.buttonDone : load ? COPY.buttonLoading : COPY.button;
      button.dataset.done = String(done);
      const tw = Math.max(0, 1 - Math.abs(t - AT.title) / 0.25);
      title.textContent = t > AT.title && t < AT.doneEnd ? COPY.titleDone : COPY.title;
      title.style.filter = tw > 0.02 ? `blur(${tw * 8}px)` : "none";
      subtitle.textContent =
        t > AT.title && t < AT.doneEnd
          ? COPY.subtitleDone
          : t > AT.error && t < AT.errorEnd
            ? COPY.subtitleError
            : COPY.subtitle;

      let tg: [number, number] = [200, 520];
      for (const [tt, x, y] of TAPS) if (t >= tt) tg = [x, y];
      if (focus >= 0) tg = caretAt(focus);
      if (done) tg = [200, 300];
      look[0] += (tg[0] - look[0]) * Math.min(1, dt * 6);
      look[1] += (tg[1] - look[1]) * Math.min(1, dt * 6);

      let tp = false;
      for (const [tt, x, y] of TAPS) {
        const u = (t - tt) / 0.45;
        if (u > 0 && u < 1) {
          tap.style.left = x - 22 + "px";
          tap.style.top = y - 22 + "px";
          tap.style.opacity = String(Math.sin(Math.PI * u));
          tap.style.transform = `scale(${0.6 + 0.6 * u})`;
          tp = true;
        }
      }
      if (!tp) tap.style.opacity = "0";

      const fadeOut = 1 - seg(t, AT.fadeOut, LOOP);
      step(worry, err ? 1 : 0, dt);
      step(joy, done ? 1 : 0, dt);
      step(relief, valid && !done ? 1 : 0, dt);
      const er = clamp(worry.x, 0, 1.2);
      const jy = clamp(joy.x, 0, 1.2);
      const okk = clamp(relief.x, 0, 1.2);
      const pt = prev ?? t;
      prev = t;
      const crossed = (x: number) => pt < x && t >= x;

      rigs.forEach((c, ci) => {
        const m = c.m;
        if (crossed(AT.error + ci * 0.04)) {
          c.shake.v += (ci % 2 ? -1 : 1) * 260;
          c.sq.v -= 7;
        }
        if (crossed(AT.fixed + ci * 0.05)) c.sq.v += 4;
        for (const h of HOPS) {
          if (crossed(h + ci * 0.07)) {
            c.hop.v -= 420;
            c.sq.v -= 10;
          }
        }
        if (t < pt) {
          c.hop.x = c.hop.v = 0;
          c.shake.x = c.shake.v = 0;
        }
        step(c.hop, 0, dt);
        step(c.shake, 0, dt);
        step(c.sq, 0, dt);

        const pop = clamp((t - m.delay) / 0.6);
        const ps = pop < 1 ? eio(pop) * (1 + Math.sin(pop * Math.PI) * 0.16) : 1;
        const dx = look[0] - m.x;
        const dy = look[1] - m.y;
        step(c.lean, clamp(dx / 300, -1, 1) * 5, dt);
        const stretch = clamp(-c.hop.v / 1800, -0.12, 0.14) + c.sq.x * 0.012;
        const sx = ps * fadeOut * (1 - stretch * 0.6) * (1 + Math.sin(T * 2 + ci) * 0.012);
        const sy = ps * fadeOut * (1 + stretch) * (1 - er * 0.04) * (1 + Math.sin(T * 2 + ci + 1) * 0.012);
        c.root.setAttribute(
          "transform",
          `translate(${m.x} ${m.y + c.hop.x * 0.06}) rotate(${m.rot + c.lean.x + c.shake.x * 0.06 + Math.sin(T * 1.1 + ci) * 1.2}) scale(${sx.toFixed(4)},${sy.toFixed(4)})`
        );

        const ang = (-m.rot * Math.PI) / 180;
        const rx0 = dx * Math.cos(ang) - dy * Math.sin(ang);
        const ry0 = dx * Math.sin(ang) + dy * Math.cos(ang);
        const dd = Math.hypot(rx0, ry0) || 1;
        step(c.turnX, (rx0 / dd) * 7, dt);
        step(c.turnY, (ry0 / dd) * 5, dt);
        c.face.setAttribute("transform", `translate(${c.turnX.x.toFixed(2)} ${c.turnY.x.toFixed(2)})`);

        c.eyes.forEach((e, k) => {
          const ex = look[0] - (m.x + e.x);
          const ey = look[1] - (m.y + e.y);
          const rx = ex * Math.cos(ang) - ey * Math.sin(ang);
          const ry = ex * Math.sin(ang) + ey * Math.cos(ang);
          const d = Math.hypot(rx, ry) || 1;
          const reach = e.r * 0.42;
          const tx = (rx / d) * reach * Math.min(1, d / 70);
          const ty = (ry / d) * reach * Math.min(1, d / 70);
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
          e.pupil.setAttribute("cx", e.px.toFixed(2));
          e.pupil.setAttribute("cy", e.py.toFixed(2));
          e.pupil.setAttribute("r", pupR.toFixed(2));

          const ph = (T + ci * 0.83) % 4.6;
          const bl = ph < 0.16 ? Math.sin((ph / 0.16) * Math.PI) : 0;
          const lidH = Math.max(bl, er * 0.3);
          e.lid.setAttribute("height", ((2 * e.r + 4) * lidH).toFixed(2));
          const hj = clamp(jy);
          [e.white, e.pupil, e.lid].forEach((z) => z.setAttribute("opacity", (1 - hj).toFixed(3)));
          e.happy.setAttribute("opacity", hj.toFixed(3));
          const big = 1 + er * 0.1;
          e.white.setAttribute("r", String(e.r * big));
          e.clip.setAttribute("r", String(e.r * big + 1.5));
          const side = c.eyes.length === 1 ? 0 : k === 0 ? 1 : -1;
          e.brow.setAttribute("opacity", clamp(er).toFixed(3));
          e.brow.setAttribute("transform", `translate(0 ${(-3 * er).toFixed(2)}) rotate(${(side * -18 * er).toFixed(2)})`);
        });

        const sw = (T * 0.9 + ci * 0.3) % 1;
        c.sweat.setAttribute("transform", `translate(${c.sweatAt[0]} ${(c.sweatAt[1] + sw * 14).toFixed(1)})`);
        c.sweat.setAttribute("opacity", (clamp(er) * (1 - sw)).toFixed(3));
        c.blush.setAttribute("opacity", (clamp(jy) * 0.9).toFixed(3));
        const hf = (T * 0.7 + ci * 0.37) % 1;
        c.heart.setAttribute(
          "transform",
          `translate(${(c.heartAt[0] + Math.sin(hf * 6) * 3).toFixed(1)} ${(c.heartAt[1] - hf * 22).toFixed(1)}) scale(${(0.8 + 0.3 * hf).toFixed(2)})`
        );
        c.heart.setAttribute("opacity", (clamp(jy) * Math.sin(Math.PI * hf)).toFixed(3));

        const [mx, my, mw] = m.mouth;
        const smVal = lerp(0.25, -0.85, clamp(er)) * (1 - Math.max(okk * 0.7, jy)) + Math.max(okk * 0.55, jy);
        const op = clamp(jy);
        const w = mw * (1 + 0.15 * jy - 0.15 * er);
        const cy1 = my + w * 0.85 * smVal + op * w * 0.5;
        const cy2 = my + op * w * 0.25;
        c.mouth.setAttribute(
          "d",
          `M${(mx - w).toFixed(1)} ${my} Q${mx} ${cy1.toFixed(1)} ${(mx + w).toFixed(1)} ${my} Q${mx} ${cy2.toFixed(1)} ${(mx - w).toFixed(1)} ${my}Z`
        );
        c.mouth.setAttribute("fill", `rgba(${INK_RGB},${op.toFixed(3)})`);
        c.tongue.setAttribute("cx", String(mx));
        c.tongue.setAttribute("cy", (my + w * 0.6 * op).toFixed(1));
        c.tongue.setAttribute("opacity", (op * 0.9).toFixed(3));
        c.tongue.setAttribute("rx", (w * 0.45 * op).toFixed(2));
      });

      stars.forEach((g, i) => {
        const st = STARS[i];
        const tw = 0.75 + 0.25 * Math.sin(T * 3 + i * 1.7);
        const b = 1 + jy * (0.6 + 0.4 * Math.sin(T * 9 + i));
        g.setAttribute("transform", `translate(${st[0]} ${st[1]}) rotate(${T * 20 + i * 30}) scale(${tw * b * fadeOut})`);
      });
      root.style.opacity = String(seg(t, 0, 0.4) * (1 - seg(t, 17.5, LOOP)));
    };

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    if (reduced) {
      for (let k = 0; k <= Math.round(12 * 60); k++) draw((k * 1000) / 60);
    } else {
      const loop = (now: number) => {
        draw(now);
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    }

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", fit);
    };
  }, []);

  return (
    <div className={s.viewport}>
      <header className={s.topBar}>
        <Link href="/">&larr; PayEven</Link>
        <div className={s.topRight}>
          <Link href="/login">Sign in</Link>
          <Link href="/dashboard" className={s.vaultPill}>
            Open Vault &rarr;
          </Link>
        </div>
      </header>

      <div ref={stageRef} className={s.stage} role="region" aria-label="PayEven crew mobile sign-up showcase">
        <div ref={phoneRef} className={s.phone}>
          <svg className={s.layer}>
            {STARS.map(([, , r], i) => (
              <g key={i} data-part="star">
                <path d={starPath(r)} stroke={INK} strokeWidth={1.6} strokeLinecap="round" opacity={0.55} />
              </g>
            ))}
            {BACK.map((m) => (
              <Character key={m.id} member={m} />
            ))}
          </svg>

          <div className={s.time}>{COPY.time}</div>
          <div className={s.island} />
          <div className={s.status}>
            <svg width="18" height="11" fill="currentColor">
              <rect x="0" y="7" width="3" height="4" rx="1" />
              <rect x="5" y="5" width="3" height="6" rx="1" />
              <rect x="10" y="2.5" width="3" height="8.5" rx="1" />
              <rect x="15" y="0" width="3" height="11" rx="1" />
            </svg>
            <svg width="26" height="12">
              <rect x=".5" y=".5" width="22" height="11" rx="3.5" fill="none" stroke="currentColor" opacity=".4" />
              <rect x="2.5" y="2.5" width="16" height="7" rx="2" fill="currentColor" />
            </svg>
          </div>

          <div className={s.title} data-part="title">
            {COPY.title}
          </div>
          <div className={s.subtitle} data-part="subtitle">
            {COPY.subtitle}
          </div>

          <div className={`${s.label} ${s.nameLabel}`}>{COPY.nameLabel}</div>
          <div className={`${s.field} ${s.name}`} data-part="field">
            <span className={s.placeholder} data-part="placeholder">
              {COPY.namePlaceholder}
            </span>
            <span data-part="value" />
            <span className={s.caret} data-part="caret" />
          </div>

          <div className={`${s.label} ${s.emailLabel}`}>{COPY.emailLabel}</div>
          <div className={`${s.field} ${s.email}`} data-part="field">
            <span className={s.placeholder} data-part="placeholder">
              {COPY.emailPlaceholder}
            </span>
            <span data-part="value" />
            <span className={s.caret} data-part="caret" />
            <span className={s.check} data-part="check">
              {COPY.check}
            </span>
          </div>
          <div className={s.error} data-part="error">
            {COPY.error}
          </div>

          <div className={`${s.label} ${s.passwordLabel}`}>{COPY.passwordLabel}</div>
          <div className={`${s.field} ${s.password}`} data-part="field">
            <span className={s.placeholder} data-part="placeholder">
              {COPY.passwordPlaceholder}
            </span>
            <span className={s.dots} data-part="value" />
            <span className={s.caret} data-part="caret" />
          </div>
          <div className={s.meter}>
            <div className={s.strength} data-part="strength" />
          </div>

          <button
            type="button"
            className={s.button}
            data-part="button"
            onClick={() => router.push("/dashboard")}
          >
            <span data-part="button-label">{COPY.button}</span>
            <svg className={s.spinner} data-part="spinner" viewBox="0 0 20 20">
              <circle className={s.spinnerTrack} cx="10" cy="10" r="8" />
              <path className={s.spinnerArc} d="M10 2a8 8 0 0 1 8 8" />
            </svg>
          </button>

          <div className={s.member}>
            {COPY.member} <Link href="/login">{COPY.login}</Link>
          </div>

          <svg className={`${s.layer} ${s.front}`}>
            {FRONT.map((m) => (
              <Character key={m.id} member={m} />
            ))}
          </svg>
          <div className={s.tap} data-part="tap" />
        </div>
      </div>
    </div>
  );
}
