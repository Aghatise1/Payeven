"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import s from "./PipLoginPayEven.module.css";

const TEXT = {
  cap: "PayEven Vault",
  title: "Welcome back",
  email: "Email",
  password: "Password",
  e1: "adaeze@payeven",
  e2: ".ng",
  error: "Add the domain",
  signIn: "Sign in to Vault",
  checking: "Verifying key",
  welcome: "Welcome back, Adaeze",
  scene:
    "PayEven Vault sign-in card watched by Pip, a small white robot whose LED eyes read along as you type, shake on email typos, hide behind his hands for passwords, and jump with heart eyes when you sign in.",
};

const ARROW =
  "M220.49,207.8,207.8,220.49a12,12,0,0,1-17,0l-56.57-56.57L115,214.08l-.13.33A15.84,15.84,0,0,1,100.26,224l-.78,0a15.82,15.82,0,0,1-14.41-11L32.8,52.92A15.95,15.95,0,0,1,52.92,32.8L213,85.07a16,16,0,0,1,1.41,29.8l-.33.13-50.16,19.27,56.57,56.56A12,12,0,0,1,220.49,207.8Z";

const TAU = Math.PI * 2;
const cl = (v: number) => Math.min(1, Math.max(0, v));
const L = (a: number, b: number, k: number) => a + (b - a) * k;
const sm = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const eio = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const hash = (i: number) => {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

// --- 19 x 14 LED matrix ---
const COLS = 19;
const ROWS = 14;
const PITCH = 8;
const DOT = 5.4;
const RADIUS = 1.8;
const GLOW_R = 4.2;
const OX = (164 - (COLS - 1) * PITCH) / 2;
const OY = (124 - (ROWS - 1) * PITCH) / 2;
const SCREEN = { w: 164, h: 124, dpr: 2 };

type Expr =
  | "idle"
  | "blink"
  | "read"
  | "star"
  | "heart"
  | "happy"
  | "sleepy"
  | "shy"
  | "cross"
  | "load"
  | "off";

const E: Record<Exclude<Expr, "load">, string[]> = {
  idle: ["..###..", ".#####.", "#######", "#######", "#######", "#######", ".#####.", "..###..", "......."],
  blink: [".......", ".......", ".......", ".......", "#######", ".......", ".......", ".......", "......."],
  read: [".......", ".......", ".......", ".#####.", "#######", "#######", ".#####.", ".......", "......."],
  star: ["...#...", "...#...", "..###..", "#######", "..###..", "..#.#..", ".#...#.", ".......", "......."],
  heart: [".......", ".##.##.", "#######", "#######", ".#####.", "..###..", "...#...", ".......", "......."],
  happy: [".......", ".......", "..###..", ".#...#.", "#.....#", ".......", ".......", ".......", "......."],
  sleepy: [".......", ".......", ".......", ".......", ".......", "#######", ".#####.", ".......", "......."],
  shy: [".......", ".......", ".......", ".......", ".#####.", "#######", ".......", ".......", "......."],
  cross: ["#.....#", ".#...#.", "..#.#..", "...#...", "..#.#..", ".#...#.", "#.....#", ".......", "......."],
  off: [".......", ".......", ".......", ".......", ".......", ".......", ".......", ".......", "......."],
};
const RING: [number, number][] = [
  [3, 1],
  [5, 2],
  [6, 4],
  [5, 6],
  [3, 7],
  [1, 6],
  [0, 4],
  [1, 2],
];
const EYE_COLS = [2, 10];
const FIXED: Expr[] = ["sleepy", "happy", "heart", "star", "load", "shy", "cross"];
const free = (n: Expr) => !FIXED.includes(n);

function bitmap(name: Expr, gx: number, gy: number, t: number, mask?: [number, number]) {
  const g = new Float32Array(COLS * ROWS);
  EYE_COLS.forEach((ex, ei) => {
    if (mask && mask[ei]) return;
    if (name === "load") {
      RING.forEach(([c, r], j) => {
        const ph = (((j / 8 - t * 1.6) % 1) + 1) % 1;
        g[(3 + r) * COLS + (ex + c)] = 0.25 + 0.75 * Math.pow(1 - ph, 3);
      });
      return;
    }
    const b = E[name];
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 7; c++) {
        if (b[r][c] === "#") {
          const x = ex + c + gx;
          const y = 2 + r + gy;
          if (x >= 0 && x < COLS && y >= 0 && y < ROWS) g[y * COLS + x] = 1;
        }
      }
    }
  });
  return g;
}

function drawLED(
  led: CanvasRenderingContext2D,
  glow: CanvasRenderingContext2D,
  A: Float32Array,
  B: Float32Array,
  k: number
) {
  [led, glow].forEach((c) => {
    c.setTransform(SCREEN.dpr, 0, 0, SCREEN.dpr, 0, 0);
    c.clearRect(0, 0, SCREEN.w, SCREEN.h);
  });
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const i = y * COLS + x;
      const kk = sm(cl((k - hash(i) * 0.4) / 0.6));
      const v = L(A[i], B[i], kk);
      const px = OX + x * PITCH;
      const py = OY + y * PITCH;
      led.fillStyle = "rgba(255,255,255,.04)";
      led.beginPath();
      led.roundRect(px - DOT / 2, py - DOT / 2, DOT, DOT, RADIUS);
      led.fill();
      if (v > 0.01) {
        led.fillStyle = `rgba(246,244,236,${v})`;
        led.beginPath();
        led.roundRect(px - DOT / 2, py - DOT / 2, DOT, DOT, RADIUS);
        led.fill();
        glow.fillStyle = `rgba(255,196,154,${v * 0.8})`;
        glow.beginPath();
        glow.arc(px, py, GLOW_R, 0, TAU);
        glow.fill();
      }
    }
  }
}

const DUR = 14;
const CP: [number, number, number][] = [
  [0, 1180, 1000],
  [1.4, 1180, 1000],
  [2.3, 330, 602],
  [3.95, 330, 602],
  [4.25, 330, 670],
  [5.25, 330, 670],
  [5.6, 520, 602],
  [6.5, 520, 602],
  [6.9, 330, 670],
  [8.7, 330, 670],
  [9.5, 600, 744],
  [10.2, 600, 744],
  [11.6, 1010, 980],
  [12.3, 1180, 1120],
  [14, 1180, 1120],
];
const EX: [number, Expr][] = [
  [0, "idle"],
  [0.8, "blink"],
  [0.92, "idle"],
  [2.45, "read"],
  [4.0, "idle"],
  [4.3, "cross"],
  [5.6, "idle"],
  [5.75, "read"],
  [6.2, "happy"],
  [6.95, "shy"],
  [8.85, "idle"],
  [9.55, "star"],
  [10.25, "load"],
  [11.1, "heart"],
  [12.2, "happy"],
  [12.9, "sleepy"],
  [13.65, "blink"],
  [13.78, "idle"],
];
const CLICKS = [2.3, 4.25, 5.6, 6.9, 10.2];
const REST: [number, number][] = [
  [648, 420],
  [792, 420],
];
const COVER: [number, number][] = [
  [684, 352],
  [748, 352],
];
const EYE_AT = { x: 740, y: 380 };
const RED = {
  glow: "radial-gradient(circle at 36% 32%,#fff1ef 0 16%,#ff7a6e 52%,#e5484d 100%)",
  halo: "radial-gradient(circle,rgba(255,110,100,.55),rgba(255,110,100,0) 70%)",
  ear: "#ff6b61",
  earGreen: "#8ff0c2",
};

function cursorAt(t: number): [number, number] {
  for (let i = 0; i < CP.length - 1; i++) {
    const [a, x0, y0] = CP[i];
    const [b, x1, y1] = CP[i + 1];
    if (t >= a && t <= b) {
      const k = eio((t - a) / (b - a));
      const bow = Math.sin(Math.PI * k) * (i === 1 ? -70 : i === 9 ? -24 : 0);
      return [L(x0, x1, k), L(y0, y1, k) + bow];
    }
  }
  return [1180, 1120];
}

function headMotion(t: number) {
  let ty = 2 * Math.sin((t * TAU) / 2);
  let rot = 0;
  let sx = 1;
  let sy = 1;
  const [mx, my] = cursorAt(t);
  const on = mx < 1080 && my < 1100;
  rot = (on ? Math.max(-1, Math.min(1, (mx - 740) / 400)) : Math.sin((t * TAU) / 7) * 0.6) * 5;
  if ((t > 2.5 && t < 3.75) || (t > 5.75 && t < 6.15)) {
    const kk = (t - (t < 5 ? 2.5 : 5.75)) / 0.12;
    ty += -3 * Math.max(0, Math.sin(kk * Math.PI));
  }
  if (t > 4.3 && t < 5.4) {
    const u = t - 4.3;
    rot += 9 * Math.sin(u * TAU * 2.2) * Math.exp(-2.2 * u);
    ty += 6 * sm(cl(u / 0.2)) * (1 - sm(cl((u - 0.8) / 0.3)));
  }
  if (t > 6.2 && t < 6.9) ty -= 8 * Math.sin(Math.PI * cl((t - 6.2) / 0.35));
  if (t > 6.95 && t < 8.85) ty += 8 * sm(cl((t - 6.95) / 0.3)) * (1 - sm(cl((t - 8.6) / 0.25)));
  if (t > 9.55 && t < 10.25) ty -= 14 * sm(cl((t - 9.55) / 0.3));
  if (t >= 10.25 && t < 11.1) {
    ty -= 14;
    rot += 3 * Math.sin((t - 10.25) * TAU * 1.4);
  }
  if (t >= 11.1 && t < 12.2) {
    const u = t - 11.1;
    let h = -14 - 38 * Math.sin(Math.PI * cl(u / 0.46));
    if (u > 0.46) h = -14 + 12 * Math.exp(-5 * (u - 0.46)) * Math.sin((u - 0.46) * 14);
    ty += L(h, 0, sm(cl((u - 0.65) / 0.45)));
    const sq = u < 0.08 ? u / 0.08 : u > 0.44 && u < 0.56 ? 1 - (u - 0.44) / 0.12 : 0;
    sx = 1 + 0.05 * sq;
    sy = 1 - 0.05 * sq;
  }
  const sink = t > 12.9 ? sm(cl((t - 12.9) / 0.6)) * (1 - sm(cl((t - 13.5) / 0.45))) : 0;
  ty += 24 * sink;
  rot *= 1 - sink;
  return { ty, rot, sx, sy };
}

function handPose(t: number): [number, number, number][] {
  const c = sm(cl((t - 6.95) / 0.35)) * (1 - sm(cl((t - 8.5) / 0.35)));
  const peek = sm(cl((t - 7.75) / 0.2)) * (1 - sm(cl((t - 8.15) / 0.2)));
  return [0, 1].map((i) => {
    const k = i === 1 ? c * (1 - peek * 0.55) : c;
    return [L(REST[i][0], COVER[i][0], k), L(REST[i][1], COVER[i][1], k), k];
  });
}

export function PipLoginPayEven() {
  const router = useRouter();
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = stageRef.current;
    if (!root) return;

    const part = <T extends Element = HTMLElement>(name: string) =>
      root.querySelector<T>(`[data-part="${name}"]`)!;
    const parts = (name: string) => [...root.querySelectorAll<HTMLElement>(`[data-part="${name}"]`)];

    const scene = part("scene");
    const led = part<HTMLCanvasElement>("led").getContext("2d");
    const ledGlow = part<HTMLCanvasElement>("ledGlow").getContext("2d");
    if (!led || !ledGlow) return;

    const [handL, handR] = parts("hand");
    const [b1, b2, b3] = parts("label");
    const p = {
      cursor: part("cursor"),
      cursorArrow: part<SVGSVGElement>("arrow"),
      pip: part("pip"),
      antenna: part("antenna"),
      glow: part("glow"),
      halo: part("halo"),
      earLights: parts("earLight"),
      led,
      ledGlow,
      hands: [handL, handR] as [HTMLElement, HTMLElement],
      emailField: part("emailField"),
      passwordField: part("passwordField"),
      emailValue: part("emailValue"),
      passwordValue: part("passwordValue"),
      emailCaret: part("emailCaret"),
      passwordCaret: part("passwordCaret"),
      error: part("error"),
      button: part("button"),
      labels: [b1, b2, b3] as [HTMLElement, HTMLElement, HTMLElement],
      spinner: part("spinner"),
    };

    const fit = () => {
      const k = Math.min(window.innerWidth, window.innerHeight) / 1080;
      root.style.transform = k === 1 ? "" : `scale(${k})`;
    };
    fit();
    window.addEventListener("resize", fit);

    const EMAIL = TEXT.e1 + TEXT.e2;
    const render = (rawT: number) => {
      const t = ((rawT % DUR) + DUR) % DUR;
      const [mx, my] = cursorAt(t);
      p.cursor.style.transform = `translate(${mx}px,${my}px)`;
      const pressed = CLICKS.some((c) => t > c && t < c + 0.14);
      p.cursorArrow.style.transform = `scale(${pressed ? 0.86 : 1})`;
      const M = headMotion(t);

      const nE =
        t < 2.5
          ? 0
          : t < 5.75
            ? Math.min(TEXT.e1.length, Math.floor((t - 2.5) / 0.12) + 1)
            : TEXT.e1.length + Math.min(TEXT.e2.length, Math.floor((t - 5.75) / 0.13) + 1);
      const nP = t < 7.25 ? 0 : Math.min(8, Math.floor((t - 7.25) / 0.15) + 1);

      let gx: number;
      let gy: number;
      const on = mx < 1080 && my < 1100;
      if ((t > 2.45 && t < 3.9) || (t > 5.75 && t < 6.2)) {
        gx = -2 + (nE / 16) * 3.4;
        gy = 2;
      } else if (t > 4.3 && t < 5.6) {
        gx = -1.5;
        gy = 2;
      } else if (on) {
        const dx = mx - EYE_AT.x;
        const dy = my - EYE_AT.y;
        const d = Math.hypot(dx, dy);
        gx = (dx / Math.max(d, 1)) * Math.min(1, d / 200) * 2.4;
        gy = (dy / Math.max(d, 1)) * Math.min(1, d / 200) * 2.4;
      } else {
        gx = 1.6 * Math.sin(((t * TAU) / 7) * 2);
        gy = 0.5 * Math.sin((t * TAU) / 7);
      }

      let ia = 0;
      for (let i = 0; i < EX.length; i++) if (t >= EX[i][0]) ia = i;
      const pv = EX[(ia + EX.length - 1) % EX.length][1];
      const cu = EX[ia][1];
      const since = t - EX[ia][0];
      const R = (n: Expr): [number, number] => (free(n) ? [Math.round(gx), Math.round(gy)] : [0, 0]);
      const A = bitmap(pv, ...R(pv), t);
      let B = bitmap(cu, ...R(cu), t);
      const pk = sm(cl((t - 7.8) / 0.14)) * (1 - sm(cl((t - 8.12) / 0.14)));
      if (pk > 0) {
        const P = bitmap("idle", -1, 2, t, [1, 0]);
        const S = bitmap("shy", 0, 0, t, [0, 1]);
        const M2 = P.map((v, i) => Math.max(v, S[i]));
        B = B.map((v, i) => L(v, M2[i], pk));
      }
      drawLED(p.led, p.ledGlow, A, B, cu === "blink" || pv === "blink" ? cl(since / 0.08) * 1.5 : cl(since / 0.34));

      p.pip.style.transform = `translateY(${M.ty}px) rotate(${M.rot}deg) scale(${M.sx},${M.sy})`;
      const Mp = headMotion((((t - 0.07) % DUR) + DUR) % DUR);
      p.antenna.style.transform = `rotate(${-(M.rot - Mp.rot) * 6 - (M.ty - Mp.ty) * 0.9 + 2.5 * Math.sin((t * TAU) / 2 + 1)}deg)`;

      const er = t > 4.3 && t < 6.15 ? sm(cl((t - 4.3) / 0.2)) * (1 - sm(cl((t - 5.95) / 0.2))) : 0;
      const glow = t > 9.55 && t < 12.2 ? sm(cl((t - 9.55) / 0.25)) * (1 - sm(cl((t - 11.8) / 0.4))) : 0;
      const pulse = t > 10.25 && t < 11.1 ? 0.6 + 0.4 * Math.sin((t - 10.25) * TAU * 2.4) : 1;
      p.glow.style.opacity = String(Math.max(glow * pulse, er));
      p.halo.style.opacity = String(Math.max(glow * pulse, er) * 0.9);
      const red = er > 0.01;
      p.glow.style.background = red ? RED.glow : "";
      p.halo.style.background = red ? RED.halo : "";
      p.earLights.forEach((b) => {
        b.style.opacity = String(Math.max(glow * pulse, er));
        b.style.background = red ? RED.ear : RED.earGreen;
      });

      handPose(t).forEach(([x, y, k], i) => {
        const h = p.hands[i];
        const lift = Math.min(0, M.ty * 0.1) * (1 - k);
        h.style.transform = `translate(${x + M.rot * 0.6 * (1 - k)}px,${y + lift + M.ty * k}px) rotate(${(i ? -1 : 1) * -14 * k}deg) scale(${1 + 0.35 * k})`;
      });

      const fe = (t > 2.3 && t < 4.25) || (t > 5.6 && t < 6.9);
      const fp = (t > 4.25 && t < 5.6) || (t > 6.9 && t < 10.2);
      p.emailField.classList.toggle(s.focused, fe && er < 0.5);
      p.passwordField.classList.toggle(s.focused, fp);
      p.emailField.style.borderColor = er > 0.01 ? `rgba(229,72,77,${0.35 + 0.65 * er})` : "";
      p.emailField.style.background = er > 0.01 ? `rgba(255,240,239,${er})` : "";
      const sh = t > 4.3 && t < 4.9 ? 7 * Math.sin((t - 4.3) * TAU * 6) * Math.exp(-5 * (t - 4.3)) : 0;
      p.emailField.style.transform = `translateX(${sh}px)`;
      p.error.style.opacity = String(er);
      p.error.style.transform = `translateY(${(1 - er) * 6}px)`;
      p.error.style.filter = er < 0.99 ? `blur(${(1 - er) * 4}px)` : "none";

      const fade = t > 13.2 ? 1 - sm(cl((t - 13.2) / 0.4)) : 1;
      const clear = t > 13.6;
      p.emailValue.textContent = clear ? "" : EMAIL.slice(0, nE);
      p.emailValue.style.opacity = String(fade);
      p.passwordValue.textContent = clear ? "" : "•".repeat(nP);
      p.passwordValue.style.opacity = String(fade);
      const blinkC = Math.floor(t * 2.5) % 2 === 0;
      p.emailCaret.style.opacity = fe && blinkC ? "1" : "0";
      p.passwordCaret.style.opacity = fp && blinkC ? "1" : "0";

      const k1 = sm(cl((t - 10.25) / 0.25)) * (1 - sm(cl((t - 11.05) / 0.2)));
      const k2 = t > 11 && t < 13.6 ? sm(cl((t - 11.1) / 0.3)) * (1 - sm(cl((t - 13.15) / 0.35))) : 0;
      const hov = t > 9.55 && t < 10.3;
      p.button.style.background = hov ? "#2b2b2b" : "#151515";
      p.button.style.transform = `scale(${pressed && t > 10 ? 0.97 : 1})`;
      const st = (el: HTMLElement, v: number, dir: number) => {
        el.style.opacity = String(v);
        el.style.transform = `translateY(${(1 - v) * 22 * dir}px)`;
        el.style.filter = v < 0.99 ? `blur(${(1 - v) * 6}px)` : "none";
      };
      st(p.labels[0], 1 - Math.max(k1, k2), -1);
      st(p.labels[1], k1, 1);
      st(p.labels[2], k2, 1);
      p.spinner.style.transform = `rotate(${t * 720}deg)`;
    };

    // --- Live interactive mode ---
    const LV = { err: -9, x: 540, y: 540, last: 0, tap: -9, expr: "idle" as Expr, prev: "idle" as Expr, at: 0, typing: -9 };
    let live = false;
    let focusF: "fe" | "fp" | null = null;
    let navTimer: number | null = null;
    const EMAIL_OK = /@.+\..+/;
    const nowSec = () => performance.now() / 1000;

    const toScene = (e: PointerEvent): [number, number] => {
      const r = scene.getBoundingClientRect();
      const k = r.width / 1080;
      return [(e.clientX - r.left) / k, (e.clientY - r.top) / k];
    };
    const inside = (el: HTMLElement, x: number, y: number) => {
      const r = el.getBoundingClientRect();
      const sc = scene.getBoundingClientRect();
      const k = sc.width / 1080;
      return x > (r.left - sc.left) / k && x < (r.right - sc.left) / k && y > (r.top - sc.top) / k && y < (r.bottom - sc.top) / k;
    };
    const checkEmail = () => {
      const v = p.emailValue.textContent ?? "";
      if (v && !EMAIL_OK.test(v)) LV.err = nowSec();
    };

    const onMove = (e: PointerEvent) => {
      if (!live) {
        live = true;
        p.emailValue.textContent = "";
        p.passwordValue.textContent = "";
        p.emailValue.style.opacity = "1";
        p.passwordValue.style.opacity = "1";
      }
      [LV.x, LV.y] = toScene(e);
      LV.last = nowSec();
    };
    const onDown = (e: PointerEvent) => {
      if ((e.target as HTMLElement)?.closest("a")) return;
      if (!live) {
        live = true;
        p.emailValue.textContent = "";
        p.passwordValue.textContent = "";
        p.emailValue.style.opacity = "1";
        p.passwordValue.style.opacity = "1";
      }
      const [x, y] = toScene(e);
      const n = nowSec();
      LV.last = n;
      const was = focusF;
      if (inside(p.emailField, x, y)) focusF = "fe";
      else if (inside(p.passwordField, x, y)) focusF = "fp";
      else if (inside(p.button, x, y)) {
        const emailVal = p.emailValue.textContent ?? "";
        if (emailVal && !EMAIL_OK.test(emailVal)) {
          LV.err = n;
        } else {
          LV.tap = n;
          focusF = null;
          if (navTimer) window.clearTimeout(navTimer);
          navTimer = window.setTimeout(() => {
            router.push("/dashboard");
          }, 1600);
        }
      } else {
        focusF = null;
      }
      if (was === "fe" && focusF !== "fe") checkEmail();
    };
    const onKey = (e: KeyboardEvent) => {
      if (!live || !focusF) return;
      const n = nowSec();
      LV.typing = n;
      LV.last = n;
      const el = focusF === "fe" ? p.emailValue : p.passwordValue;
      const v = el.textContent ?? "";
      if (e.key === "Backspace") el.textContent = v.slice(0, -1);
      else if (e.key === "Tab") {
        e.preventDefault();
        if (focusF === "fe") checkEmail();
        focusF = focusF === "fe" ? "fp" : "fe";
      } else if (e.key === "Enter") {
        e.preventDefault();
        const emailVal = p.emailValue.textContent ?? "";
        if (emailVal && !EMAIL_OK.test(emailVal)) {
          LV.err = n;
        } else {
          LV.tap = n;
          focusF = null;
          if (navTimer) window.clearTimeout(navTimer);
          navTimer = window.setTimeout(() => router.push("/dashboard"), 1600);
        }
      } else if (e.key.length === 1) {
        el.textContent = v + (focusF === "fe" ? e.key : "•");
      }
    };

    const renderLive = (n: number) => {
      p.cursor.style.display = "none";
      p.emailField.classList.toggle(s.focused, focusF === "fe");
      p.passwordField.classList.toggle(s.focused, focusF === "fp");
      const bl = Math.floor(n * 2.5) % 2 === 0;
      p.emailCaret.style.opacity = focusF === "fe" && bl ? "1" : "0";
      p.passwordCaret.style.opacity = focusF === "fp" && bl ? "1" : "0";

      const dx = LV.x - EYE_AT.x;
      const dy = LV.y - EYE_AT.y;
      const d = Math.hypot(dx, dy);
      let gx = (dx / Math.max(d, 1)) * Math.min(1, d / 200) * 2.4;
      let gy = (dy / Math.max(d, 1)) * Math.min(1, d / 200) * 2.4;
      const over = inside(p.button, LV.x, LV.y);
      const tu = n - LV.tap;
      const cover = focusF === "fp";
      const typed = (p.emailValue.textContent ?? "").length;
      if (focusF === "fe" && n - LV.typing < 1.2) {
        gx = -2 + Math.min(1, typed / 16) * 3.2;
        gy = 2;
      }
      const eu = n - LV.err;
      const want: Expr =
        eu < 1.8
          ? "cross"
          : tu < 0.6
            ? "load"
            : tu < 2
              ? "heart"
              : cover
                ? "shy"
                : focusF === "fe" && n - LV.typing < 1.2
                  ? "read"
                  : over
                    ? "star"
                    : n - LV.last > 5
                      ? "sleepy"
                      : Math.floor(n * 10) % 41 === 0
                        ? "blink"
                        : "idle";
      if (want !== LV.expr) {
        LV.prev = LV.expr;
        LV.expr = want;
        LV.at = n;
      }
      const since = n - LV.at;
      const R = (x: Expr): [number, number] => (free(x) ? [Math.round(gx), Math.round(gy)] : [0, 0]);
      drawLED(p.led, p.ledGlow, bitmap(LV.prev, ...R(LV.prev), n), bitmap(LV.expr, ...R(LV.expr), n), want === "blink" ? 1 : cl(since / 0.34));

      let ty = 2 * Math.sin((n * TAU) / 2);
      let rot = Math.max(-1, Math.min(1, dx / 400)) * 5;
      if (over) ty -= 12;
      if (tu > 0.6 && tu < 1.2) ty -= 36 * Math.sin((Math.PI * (tu - 0.6)) / 0.6);
      if (LV.expr === "sleepy") ty += 24 * sm(cl(since / 0.6));
      if (cover) ty += 8;
      if (n - LV.typing < 0.15) ty -= 3;
      if (eu < 1.2) rot += 9 * Math.sin(eu * TAU * 2.2) * Math.exp(-2.2 * eu);

      const ee = eu < 1.8;
      p.emailField.style.borderColor = ee ? "#e5484d" : "";
      p.emailField.style.background = ee ? "#fff0ef" : "";
      p.emailField.style.transform = "translateX(0px)";
      p.error.style.opacity = ee ? "1" : "0";
      p.error.style.transform = "none";
      p.error.style.filter = "none";
      p.pip.style.transform = `translateY(${ty}px) rotate(${rot}deg)`;
      p.antenna.style.transform = `rotate(${-rot * 1.4}deg)`;

      const g = over || tu < 2 || ee ? 1 : 0;
      p.glow.style.opacity = String(g);
      p.halo.style.opacity = String(g * 0.9);
      p.glow.style.background = ee ? RED.glow : "";
      p.halo.style.background = ee ? RED.halo : "";
      p.earLights.forEach((b) => {
        b.style.opacity = String(g);
        b.style.background = ee ? RED.ear : RED.earGreen;
      });
      p.hands.forEach((h, i) => {
        const k = cover ? 1 : 0;
        h.style.transition = "transform .35s cubic-bezier(.3,1.2,.4,1)";
        h.style.transform = `translate(${L(REST[i][0], COVER[i][0], k)}px,${L(REST[i][1], COVER[i][1], k) + ty * k}px) rotate(${(i ? -1 : 1) * -14 * k}deg) scale(${1 + 0.35 * k})`;
      });

      b1.style.opacity = tu < 0.6 || tu < 2 ? "0" : "1";
      b2.style.opacity = tu < 0.6 ? "1" : "0";
      b3.style.opacity = tu > 0.6 && tu < 2.2 ? "1" : "0";
      b1.style.transform = b2.style.transform = b3.style.transform = "none";
      b1.style.filter = b2.style.filter = b3.style.filter = "none";
      p.spinner.style.transform = `rotate(${n * 720}deg)`;
      p.button.style.background = over ? "#f2542d" : "#151515";
      p.button.style.transform = "scale(1)";
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let disposed = false;
    let t0: number | null = null;
    render(reduced ? 11.5 : 0);

    const tick = (now: number) => {
      if (disposed) return;
      if (live) renderLive(now / 1000);
      else if (!reduced) {
        if (t0 === null) t0 = now;
        render((now - t0) / 1000);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      if (navTimer) window.clearTimeout(navTimer);
      window.removeEventListener("resize", fit);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [router]);

  const hand = (
    <div className={s.hand} data-part="hand">
      <div className={s.palm} />
      <div className={s.finger} style={{ left: 16 }} />
      <div className={s.finger} style={{ left: 24 }} />
      <div className={s.finger} style={{ left: 32 }} />
    </div>
  );

  return (
    <div className={s.pageWrap}>
      <header className={s.topBar}>
        <Link href="/">&larr; PayEven</Link>
        <div className={s.topRight}>
          <Link href="/signup">Sign up</Link>
          <Link href="/dashboard" className={s.vaultPill}>
            Open Vault &rarr;
          </Link>
        </div>
      </header>

      <div className={s.stage} ref={stageRef} role="region" aria-label={TEXT.scene}>
        <div className={s.scene} data-part="scene">
          <div className={s.pip} data-part="pip">
            <div className={`${s.ear} ${s.earLeft}`}>
              <i className={s.earSlot} />
              <b className={s.earLight} data-part="earLight" />
            </div>
            <div className={`${s.ear} ${s.earRight}`}>
              <i className={s.earSlot} />
              <b className={s.earLight} data-part="earLight" />
            </div>
            <div className={s.antenna} data-part="antenna">
              <div className={s.stem} />
              <div className={s.halo} data-part="halo" />
              <div className={s.ball} />
              <div className={s.glow} data-part="glow" />
            </div>
            <div className={s.head}>
              <div className={s.spec} />
              <div className={s.bezel} />
              <div className={s.screen}>
                <canvas className={s.ledGlow} data-part="ledGlow" width={328} height={248} />
                <canvas className={s.led} data-part="led" width={328} height={248} />
                <div className={s.glass} />
                <div className={s.arc} />
              </div>
            </div>
          </div>

          <div className={s.card}>
            <div className={s.cap}>{TEXT.cap}</div>
            <h1 className={s.title}>{TEXT.title}</h1>
            <div className={`${s.field} ${s.fieldEmail}`} data-part="emailField">
              <span className={s.label}>{TEXT.email}</span>
              <span className={s.value} data-part="emailValue" />
              <span className={s.caret} data-part="emailCaret" />
              <span className={s.error} data-part="error">
                {TEXT.error}
              </span>
            </div>
            <div className={`${s.field} ${s.fieldPassword}`} data-part="passwordField">
              <span className={s.label}>{TEXT.password}</span>
              <span className={s.dots} data-part="passwordValue" />
              <span className={s.caret} data-part="passwordCaret" />
            </div>
            <button
              type="button"
              className={s.button}
              data-part="button"
              onClick={() => {
                window.setTimeout(() => router.push("/dashboard"), 1200);
              }}
            >
              <span className={s.buttonLabel} data-part="label">
                {TEXT.signIn}
              </span>
              <span className={s.buttonLabel} data-part="label">
                <i className={s.spinner} data-part="spinner" />
                {TEXT.checking}
              </span>
              <span className={s.buttonLabel} data-part="label">
                {TEXT.welcome}
              </span>
            </button>
          </div>

          {hand}
          {hand}

          <div className={s.cursor} data-part="cursor">
            <svg data-part="arrow" width="30" height="30" viewBox="0 0 256 256" fill="currentColor">
              <path fill="#151515" stroke="#fff" strokeWidth="14" paintOrder="stroke" d={ARROW} />
            </svg>
          </div>
        </div>
      </div>

      <div className={s.hintBar}>
        Move cursor &amp; type to interact with Pip · Click Sign in to enter Vault
      </div>
    </div>
  );
}
