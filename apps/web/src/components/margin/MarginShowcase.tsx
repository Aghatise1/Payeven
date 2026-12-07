"use client";

import Link from "next/link";
import { useId, useLayoutEffect, useRef } from "react";
import {
  ArrowUpRight,
  BatteryFull,
  Check,
  ChevronLeft,
  Circle,
  CircleCheck,
  CircleDashed,
  Clock,
  Ellipsis,
  Folder,
  House,
  Landmark,
  Search,
  Send,
  Signal,
  Sparkles,
  User,
  Wallet,
  Wifi,
  X,
} from "lucide-react";
import s from "./MarginShowcase.module.css";

// --- PayEven content adapted directly into the Margin Dots 9-phone carousel ---
const OVERVIEW = {
  month: "December 2026",
  title: "PayEven",
  tabs: ["Week", "Month", "Year"],
  periods: [
    {
      label: "Saved this month",
      chip: "+18%",
      whole: "₦84,200",
      cents: ".00",
      tip: "₦14,500",
      axis: ["Dec 1", "Dec 15", "Today"],
    },
    {
      label: "Saved this year",
      chip: "+41%",
      whole: "₦641,800",
      cents: ".00",
      tip: "₦78,600",
      axis: ["Jan", "Jun", "Dec"],
    },
  ],
  payout: { when: "Stellar Yield · 14.5% APY", amount: "₦97,000" },
  active: { name: "Adobe CC Trial", meta: "7-day trial · 1d left", amount: "₦28,500" },
  next: { name: "Spotify Family", meta: "24d idle · auto-freeze ready" },
};

const SEARCH = {
  placeholder: "Cards, trials, bills",
  typed: "Ado",
  cancel: "Cancel",
  clientsCap: "Monitored plans",
  clients: [
    { mark: "A", rest: "be Creative Cloud", meta: "7-day trial · ₦28,500/mo" },
    { mark: "A", rest: "Guard VPN Pro", meta: "19d idle · ₦6,400/mo" },
    { mark: "A", rest: "Sense Boost", meta: "Paused · memo saved" },
  ],
  recentCap: "Quick filters",
  recent: ["Expiring trials", "Idle > 14d", "Yield sweeps"],
};

const PROJECT = {
  status: "Free Trial Guard",
  paid: "1 day left",
  paidAfter: "₦28,500 swept",
  title: "Adobe CC",
  client: "7-day trial · Card •••• 5594",
  total: "₦28,500",
  of: "protected/mo",
  bar: [1200, 2000, 1600, 800],
  done: { name: "Spotify · Instagram", meta: "Frozen · ₦51,000 swept" },
  later: { name: "Figma + Photopea", meta: "Cheaper swap · Free", amount: "₦0/mo" },
  due: {
    name: "Cancel before debit",
    meta: "₦28,500 · renews tomorrow",
    metaAfter: "₦28,500 · swept to Yield",
    ask: "Sweep",
    sent: "Swept",
  },
};

const REQUEST = {
  title: "Cancel & sweep",
  amount: "₦28,500",
  sub: "Adobe CC · 7-day free trial ending",
  via: "Route idle balance",
  methods: ["Main Vault", "Stellar Yield"],
  reminder: "Cancellation memo saved to receipt",
  send: "Confirm & sweep",
  sent: "Swept to Yield",
};

// --- Exact easing, chart & timeline math from Margin Dots ---
const LOOP = 8;
const MOVES = [3.3, 7.3];
const MOVE_LEN = 0.56;
const TAPS_A = [0.74, 1.92, 3.04];
const A = {
  seg: 0.78,
  label: 0.8,
  roll: 0.8,
  rollIn: 0.84,
  chart: 0.82,
  search: 1.98,
  caret: 2.2,
  type: 2.5,
  results: 2.74,
  pick: 2.98,
};
const SEARCH_BOX = { x0: 254, x1: 20, w0: 44, w1: 262, top: 68 };
const TAPS_B = [4.6, 5.36, 5.98];
const B = { open: 4.66, method: 5.4, send: 6.02, close: 6.46, done: 6.9 };
const PLATE = { x: 20, y: 380, w: 330, h: 96, r: 28 };
const SHEET = { x: 8, y: 112, w: 354, h: 404, r: 40 };
const CAROUSEL = {
  zoom: 1.96,
  step1: 610,
  step2: 520,
  shrink1: 0.15,
  shrink2: 0.08,
  tilt1: 5.5,
  tilt2: 1.5,
  drop1: 34,
  drop2: 12,
  blur1: 1.4,
  blur2: 1.2,
  dark1: 0.45,
  dark2: 0.15,
  fade2: 0.5,
  hideAt: 2.6,
  liveWithin: 0.6,
};
const PHONES = Array.from({ length: 9 }, (_, n) => n - 3);
const CW = 290;
const CH = 88;
const MONTH = [0.16, 0.28, 0.22, 0.4, 0.34, 0.5, 0.42, 0.58, 0.5, 0.66, 0.6, 0.78];
const YEAR = [0.22, 0.2, 0.34, 0.3, 0.46, 0.4, 0.56, 0.52, 0.64, 0.6, 0.76, 0.9];
const MARK = [9, 10] as const;

const cl = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const eOQ = (t: number) => 1 - Math.pow(1 - cl(t), 5);
const eOC = (t: number) => 1 - Math.pow(1 - cl(t), 3);
const eIOQ = (t: number) => {
  t = cl(t);
  return t < 0.5 ? 16 * t * t * t * t * t : 1 - Math.pow(-2 * t + 2, 5) / 2;
};
const snap = (k: number) => {
  k = cl(k);
  const c1 = 1.25;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2);
};
const press = (t: number, tp: number) => {
  const k = t - tp;
  return k > -0.02 && k < 0.2 ? Math.sin(Math.PI * cl((k + 0.02) / 0.22)) : 0;
};
const dueBar = (k: number) => `rgba(242,84,45,${0.4 + 0.6 * k})`;

function cpath(v: number[]) {
  const n = v.length;
  const P = v.map((y, i) => [(i / (n - 1)) * CW, CH - 8 - y * (CH - 24)]);
  let d = `M${P[0][0].toFixed(1)},${P[0][1].toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const p0 = P[Math.max(0, i - 1)];
    const p1 = P[i];
    const p2 = P[i + 1];
    const p3 = P[Math.min(n - 1, i + 2)];
    d += ` C${(p1[0] + (p2[0] - p0[0]) / 6).toFixed(1)},${(p1[1] + (p2[1] - p0[1]) / 6).toFixed(1)} ${(p2[0] - (p3[0] - p1[0]) / 6).toFixed(1)},${(p2[1] - (p3[1] - p1[1]) / 6).toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return { d, area: d + ` L${CW},${CH} L0,${CH} Z`, P };
}

function tapDot(el: HTMLElement, t: number, taps: number[], pos: number[][]) {
  let P: number[] | null = null;
  let a = 0;
  let sc = 1;
  taps.forEach((tp, j) => {
    const k = t - tp;
    if (k > -0.3 && k < 0.42) {
      P = pos[j];
      a = k < 0 ? eOC((k + 0.3) / 0.22) : 1 - eOC((k - 0.1) / 0.32);
      sc =
        k < 0
          ? 1.2 - 0.2 * eOC((k + 0.3) / 0.22)
          : 1 - 0.18 * Math.sin(Math.PI * cl(k / 0.16));
    }
  });
  if (!P) {
    el.style.opacity = "0";
    return;
  }
  const at: number[] = P;
  el.style.left = at[0] + "px";
  el.style.top = at[1] + "px";
  el.style.opacity = String(a);
  el.style.transform = `scale(${sc.toFixed(3)})`;
}

function drawGrain(cv: HTMLCanvasElement) {
  const g = cv.getContext("2d");
  if (!g) return;
  let a = 0x6d617267;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const im = g.createImageData(480, 270);
  for (let i = 0; i < im.data.length; i += 4) {
    const v = rnd() * 255;
    im.data[i] = im.data[i + 1] = im.data[i + 2] = v;
    im.data[i + 3] = 255;
  }
  g.putImageData(im, 0, 0);
}

const one = <T extends Element = HTMLElement>(root: Element, n: string) =>
  root.querySelector<T>(`[data-n="${n}"]`)!;
const all = <T extends Element = HTMLElement>(root: Element, n: string) => [
  ...root.querySelectorAll<T>(`[data-n="${n}"]`),
];

function centreIn(el: HTMLElement, root: HTMLElement) {
  let x = 0;
  let y = 0;
  let e: HTMLElement | null = el;
  while (e && e !== root) {
    x += e.offsetLeft;
    y += e.offsetTop;
    e = e.offsetParent as HTMLElement | null;
  }
  return [x + el.offsetWidth / 2, y + el.offsetHeight / 2];
}

const cx = (...c: (string | undefined)[]) => c.filter(Boolean).join(" ");

function StatusBar() {
  return (
    <>
      <div className={s.isl} />
      <div className={s.sb}>
        <span>9:41</span>
        <span className={s.ri}>
          <Signal size={16} strokeWidth={2.2} />
          <Wifi size={16} strokeWidth={2.2} />
          <BatteryFull size={22} strokeWidth={1.8} />
        </span>
      </div>
      <div className={s.hm} />
      <div className={s.td} data-n="td" />
    </>
  );
}

function Chars({ text }: { text: string }) {
  return (
    <>
      {[...text].map((c, i) => (
        <i key={i} data-n="ch">
          {c}
        </i>
      ))}
    </>
  );
}

function ScreenA() {
  const grad = useId();
  const c = cpath(MONTH);
  const [mo, yr] = OVERVIEW.periods;
  const marks = [s.mkLime, s.mkInk, s.mkSoft];

  return (
    <div className={s.sc} data-n="sc">
      <StatusBar />
      <div>
        <div className={s.ab} data-n="fade" data-o="0" style={{ left: 20, top: 64 }}>
          <div className={s.cap}>{OVERVIEW.month}</div>
          <div className={s.ttl} style={{ marginTop: 2 }}>
            {OVERVIEW.title}
          </div>
        </div>
        <div className={cx(s.ab, s.cb, s.gls)} data-n="fade" data-o="1" style={{ left: 306, top: 68 }}>
          <Ellipsis size={18} strokeWidth={1.75} />
        </div>
        <div className={cx(s.ab, s.card, s.gls)} data-n="fade" data-o="2" style={{ left: 20, right: 20, top: 132 }}>
          <div className={s.seg}>
            <div className={s.pl} data-n="pl" />
            <span>{OVERVIEW.tabs[0]}</span>
            <span data-n="sM" style={{ color: "#FFFFFF" }}>
              {OVERVIEW.tabs[1]}
            </span>
            <span data-n="sY">{OVERVIEW.tabs[2]}</span>
          </div>
          <div className={s.lr} style={{ marginTop: 22 }}>
            <span className={s.lbl}>
              <span className={s.ab} data-n="l0">
                {mo.label}
              </span>
              <span className={s.ab} data-n="l1" style={{ opacity: 0 }}>
                {yr.label}
              </span>
            </span>
            <span className={s.chip}>
              <span data-n="cp0">{mo.chip}</span>
              <span data-n="cp1" style={{ display: "none" }}>
                {yr.chip}
              </span>
            </span>
          </div>
          <div className={s.num}>
            <div className={s.ln} data-n="n0">
              <Chars text={mo.whole} />
              <i className={s.c} data-n="ch">
                {mo.cents}
              </i>
            </div>
            <div className={s.ln} data-n="n1">
              <Chars text={yr.whole} />
              <i className={s.c} data-n="ch">
                {yr.cents}
              </i>
            </div>
          </div>
          <div className={s.chart}>
            <svg width={CW} height={CH} viewBox={`0 0 ${CW} ${CH}`}>
              <defs>
                <linearGradient id={grad} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" style={{ stopColor: "var(--lime)" }} stopOpacity=".18" />
                  <stop offset="1" style={{ stopColor: "var(--lime)" }} stopOpacity="0" />
                </linearGradient>
              </defs>
              <line
                data-n="vl"
                x1="0"
                x2="0"
                y1="0"
                y2={CH}
                style={{ stroke: "var(--ink-30)" }}
                strokeDasharray="2 4"
              />
              <path data-n="ar" d={c.area} fill={`url(#${grad})`} />
              <path
                data-n="pt"
                d={c.d}
                fill="none"
                style={{ stroke: "var(--lime)" }}
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray="0.1 7"
              />
              <circle data-n="m1" r="9" style={{ fill: "#FFFFFF", stroke: "var(--lime)" }} strokeWidth="2" />
              <circle data-n="m2" r="3.5" style={{ fill: "var(--lime)" }} />
            </svg>
            <div className={s.tip} data-n="tip">
              <span data-n="tp0">{mo.tip}</span>
            </div>
          </div>
          <div className={s.ax}>
            <div data-n="a0">
              {mo.axis.map((a) => (
                <span key={a}>{a}</span>
              ))}
            </div>
            <div data-n="a1" style={{ opacity: 0 }}>
              {yr.axis.map((a) => (
                <span key={a}>{a}</span>
              ))}
            </div>
          </div>
        </div>

        <div className={cx(s.plate, s.gls)} data-n="fade" data-o="5" style={{ top: 652, height: 72, zIndex: 1 }}>
          <div className={s.tx}>
            <b>{OVERVIEW.next.name}</b>
            <em className={s.dim}>{OVERVIEW.next.meta}</em>
          </div>
        </div>
        <div className={cx(s.plate, s.gls)} data-n="fade" data-o="4" style={{ top: 564, height: 80, zIndex: 2 }}>
          <div className={cx(s.ic, s.icSoft)}>
            <Clock size={18} strokeWidth={1.75} />
          </div>
          <div className={s.tx}>
            <b>{OVERVIEW.active.name}</b>
            <em className={s.dim}>{OVERVIEW.active.meta}</em>
          </div>
          <span className={cx(s.mono, s.amt)}>{OVERVIEW.active.amount}</span>
        </div>
        <div className={cx(s.plate, s.lime)} data-n="fade" data-o="3" style={{ top: 460, height: 96, zIndex: 3 }}>
          <div className={cx(s.ic, s.icInk)}>
            <Wallet size={20} strokeWidth={1.75} />
          </div>
          <div className={s.tx}>
            <em>{OVERVIEW.payout.when}</em>
            <b style={{ fontSize: 20, lineHeight: "24px", marginTop: 2 }}>{OVERVIEW.payout.amount}</b>
          </div>
          <div className={s.go}>
            <ArrowUpRight size={18} strokeWidth={1.75} />
          </div>
        </div>
        <div className={cx(s.tb, s.gls)} data-n="fade" data-o="6">
          <span className={s.on}>
            <House size={20} strokeWidth={1.75} />
          </span>
          <span>
            <Folder size={22} strokeWidth={1.75} />
          </span>
          <span>
            <Wallet size={22} strokeWidth={1.75} />
          </span>
          <span>
            <User size={22} strokeWidth={1.75} />
          </span>
        </div>
      </div>

      <div className={cx(s.sm, s.gls)} data-n="sm">
        <span className={s.si} data-n="si">
          <Search size={18} strokeWidth={1.75} />
        </span>
        <span className={s.q} data-n="q">
          <span data-n="qt" />
          <span className={s.car} data-n="car" />
          <span className={s.phd} data-n="phd">
            {SEARCH.placeholder}
          </span>
        </span>
      </div>
      <div className={s.cancel} data-n="cancel">
        {SEARCH.cancel}
      </div>
      <div>
        <div className={cx(s.ab, s.cap)} data-n="r0" style={{ left: 20, top: 136 }}>
          {SEARCH.clientsCap}
        </div>
        <div className={cx(s.grp, s.gls)} data-n="r1">
          <div className={s.hl} data-n="hl" />
          {SEARCH.clients.map((item, i) => (
            <div className={s.rr} data-n={i === 0 ? "rN" : undefined} key={item.rest}>
              <div className={cx(s.mk, marks[i])}>{item.mark}</div>
              <div className={s.tx}>
                <b>
                  <u>{SEARCH.typed}</u>
                  {item.rest}
                </b>
                <em>{item.meta}</em>
              </div>
              <ArrowUpRight size={18} strokeWidth={1.75} />
            </div>
          ))}
        </div>
        <div className={cx(s.ab, s.cap)} data-n="r2" style={{ left: 20, top: 392 }}>
          {SEARCH.recentCap}
        </div>
        <div className={s.tags} data-n="r3">
          {SEARCH.recent.map((r) => (
            <span className={s.gls} key={r}>
              <Clock size={14} strokeWidth={1.75} />
              {r}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function ScreenB() {
  const barClasses = [undefined, undefined, s.sgDue, s.sgLater];
  return (
    <div className={s.sc} data-n="sc">
      <StatusBar />
      <div className={cx(s.ab, s.cb, s.gls)} style={{ left: 20, top: 64 }}>
        <ChevronLeft size={20} strokeWidth={1.75} />
      </div>
      <div className={cx(s.ab, s.cb, s.gls)} style={{ left: 306, top: 64 }}>
        <Ellipsis size={18} strokeWidth={1.75} />
      </div>
      <div className={cx(s.ab, s.card, s.gls)} style={{ left: 20, right: 20, top: 128 }}>
        <div className={s.headRow}>
          <span className={s.pill}>
            <i />
            {PROJECT.status}
          </span>
          <span className={cx(s.dim, s.paid)} data-n="lgD">
            {PROJECT.paid}
          </span>
        </div>
        <div className={s.pTitle}>{PROJECT.title}</div>
        <div className={cx(s.dim, s.pSub)}>{PROJECT.client}</div>
        <div className={s.big}>
          <b>{PROJECT.total}</b>
          <small>{PROJECT.of}</small>
        </div>
        <div className={s.sgb}>
          {PROJECT.bar.map((v, i) => (
            <i key={i} className={barClasses[i]} data-n={i === 2 ? "sD" : undefined} style={{ flex: v }} />
          ))}
        </div>
      </div>
      <div className={cx(s.plate, s.gls)} style={{ top: 572, height: 72, zIndex: 1 }}>
        <div className={s.tx}>
          <b>{PROJECT.done.name}</b>
          <em className={s.dim}>{PROJECT.done.meta}</em>
        </div>
        <CircleCheck size={18} strokeWidth={1.75} />
      </div>
      <div className={cx(s.plate, s.gls)} style={{ top: 484, height: 80, zIndex: 2 }}>
        <div className={cx(s.ic, s.icSoft)}>
          <Circle size={18} strokeWidth={1.75} />
        </div>
        <div className={s.tx}>
          <b>{PROJECT.later.name}</b>
          <em className={s.dim}>{PROJECT.later.meta}</em>
        </div>
        <span className={cx(s.mono, s.amt)}>{PROJECT.later.amount}</span>
      </div>

      <div className={s.ov} data-n="ov" />
      <div className={cx(s.mp, s.lime)} data-n="mp">
        <div className={s.pc} data-n="pc">
          <div className={cx(s.plate, s.inner)}>
            <div className={cx(s.ic, s.icInk)}>
              <span data-n="pi0">
                <CircleDashed size={20} strokeWidth={1.75} />
              </span>
              <span className={s.ab} data-n="pi1" style={{ opacity: 0 }}>
                <Check size={20} strokeWidth={2} />
              </span>
            </div>
            <div className={s.tx}>
              <b>{PROJECT.due.name}</b>
              <em className={s.sub2}>
                <span className={s.ab} data-n="ps0">
                  {PROJECT.due.meta}
                </span>
                <span className={s.ab} data-n="ps1" style={{ opacity: 0 }}>
                  {PROJECT.due.metaAfter}
                </span>
              </em>
            </div>
            <div className={s.rb} data-n="rb">
              <span data-n="b0">
                <Send size={15} strokeWidth={1.75} />
                {PROJECT.due.ask}
              </span>
              <span data-n="b1">
                <Check size={15} strokeWidth={2} />
                {PROJECT.due.sent}
              </span>
            </div>
          </div>
        </div>

        <div className={s.sc2} data-n="sc2">
          <div className={s.grab} />
          <div className={s.sheetHead}>
            <span className={s.sheetTitle}>{REQUEST.title}</span>
            <span className={cx(s.cb, s.close)}>
              <X size={16} strokeWidth={1.75} />
            </span>
          </div>
          <div className={s.sheetAmt}>{REQUEST.amount}</div>
          <div className={s.sheetSub}>{REQUEST.sub}</div>
          <div className={s.sheetCap}>{REQUEST.via}</div>
          <div className={s.chips} data-n="chips">
            <div className={s.cpl} data-n="cpl" />
            <span data-n="c0">
              <Landmark size={15} strokeWidth={1.75} />
              {REQUEST.methods[0]}
            </span>
            <span data-n="c1">
              <Sparkles size={15} strokeWidth={1.75} />
              {REQUEST.methods[1]}
            </span>
          </div>
          <div className={s.remind}>
            <Clock size={16} strokeWidth={1.75} />
            {REQUEST.reminder}
          </div>
          <div className={s.sbt} data-n="sbt">
            <span data-n="t0">{REQUEST.send}</span>
            <span data-n="t1">
              <Check size={18} strokeWidth={2} />
              {REQUEST.sent}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function MarginShowcase() {
  const fitRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const grainRef = useRef<HTMLCanvasElement>(null);

  useLayoutEffect(() => {
    const fitBox = fitRef.current;
    const stage = stageRef.current;
    const row = rowRef.current;
    const grain = grainRef.current;
    if (!fitBox || !stage || !row || !grain) return;

    const phoneEls = [...row.children].filter((e): e is HTMLElement => e instanceof HTMLElement);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let alive = true;
    let raf = 0;

    const fit = () => {
      const r = fitBox.getBoundingClientRect();
      const sc = Math.min(r.width / 1920, r.height / 1080);
      stage.style.transform = `translate(-50%,-50%) scale(${sc})`;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(fitBox);
    drawGrain(grain);

    const place = (els: { i: number; el: HTMLElement }[], T: number) => {
      const t = ((T % LOOP) + LOOP) % LOOP;
      const h = snap((t - MOVES[0]) / MOVE_LEN) + snap((t - MOVES[1]) / MOVE_LEN);
      for (const p of els) {
        const d = p.i - h;
        const ad = Math.abs(d);
        const a = Math.min(ad, 1);
        const b = Math.max(ad - 1, 0);
        const sg = Math.sign(d);
        p.el.classList.toggle(s.live, ad < CAROUSEL.liveWithin);
        const x = sg * (a * CAROUSEL.step1 + b * CAROUSEL.step2);
        const sc = CAROUSEL.zoom * (1 - a * CAROUSEL.shrink1 - b * CAROUSEL.shrink2);
        const rz = sg * a * CAROUSEL.tilt1 + sg * b * CAROUSEL.tilt2;
        const y = a * CAROUSEL.drop1 + b * CAROUSEL.drop2;
        p.el.style.transform = `translate(${x.toFixed(2)}px,${y.toFixed(2)}px) rotate(${rz.toFixed(3)}deg) scale(${sc.toFixed(4)})`;
        const blur = a * CAROUSEL.blur1 + b * CAROUSEL.blur2;
        const br = 1 - a * CAROUSEL.dark1 - b * CAROUSEL.dark2;
        p.el.style.filter = ad < 0.02 ? "none" : `blur(${blur.toFixed(2)}px) brightness(${br.toFixed(3)})`;
        p.el.style.opacity = String(cl(1 - b * CAROUSEL.fade2, 0, 1));
        p.el.style.zIndex = String(100 - Math.round(ad * 10));
        p.el.style.visibility = ad > CAROUSEL.hideAt ? "hidden" : "visible";
      }
    };

    place(
      phoneEls.map((el) => ({ i: Number(el.dataset.i), el })),
      reduced ? 1.6 : 0
    );

    const nodesA = (ph: HTMLElement) => {
      const sc = one(ph, "sc");
      const n = {
        sc,
        td: one(ph, "td"),
        pl: one(ph, "pl"),
        sM: one(ph, "sM"),
        sY: one(ph, "sY"),
        l0: one(ph, "l0"),
        l1: one(ph, "l1"),
        cp0: one(ph, "cp0"),
        cp1: one(ph, "cp1"),
        n0: all(one(ph, "n0"), "ch"),
        n1: all(one(ph, "n1"), "ch"),
        pt: one<SVGPathElement>(ph, "pt"),
        ar: one<SVGPathElement>(ph, "ar"),
        m1: one<SVGCircleElement>(ph, "m1"),
        m2: one<SVGCircleElement>(ph, "m2"),
        vl: one<SVGLineElement>(ph, "vl"),
        tip: one(ph, "tip"),
        tp0: one(ph, "tp0"),
        a0: one(ph, "a0"),
        a1: one(ph, "a1"),
        fade: all(ph, "fade").sort((a, b) => Number(a.dataset.o) - Number(b.dataset.o)),
        sm: one(ph, "sm"),
        si: one(ph, "si"),
        qt: one(ph, "qt"),
        car: one(ph, "car"),
        phd: one(ph, "phd"),
        q: one(ph, "q"),
        can: one(ph, "cancel"),
        rows: [one(ph, "r0"), one(ph, "r1"), one(ph, "r2"), one(ph, "r3")],
        hl: one(ph, "hl"),
        rN: one(ph, "rN"),
      };
      return {
        ...n,
        taps: [centreIn(n.sY, sc), [284, 90], [185, 200]],
      };
    };

    const nodesB = (ph: HTMLElement) => {
      const n = {
        sc: one(ph, "sc"),
        td: one(ph, "td"),
        mp: one(ph, "mp"),
        pc: one(ph, "pc"),
        sc2: one(ph, "sc2"),
        ov: one(ph, "ov"),
        cpl: one(ph, "cpl"),
        c0: one(ph, "c0"),
        c1: one(ph, "c1"),
        t0: one(ph, "t0"),
        t1: one(ph, "t1"),
        sbt: one(ph, "sbt"),
        ps0: one(ph, "ps0"),
        ps1: one(ph, "ps1"),
        pi0: one(ph, "pi0"),
        pi1: one(ph, "pi1"),
        b0: one(ph, "b0"),
        b1: one(ph, "b1"),
        rb: one(ph, "rb"),
        sD: one(ph, "sD"),
        lgD: one(ph, "lgD"),
      };
      const chips = one(ph, "chips");
      const cw = [n.c0.offsetLeft, n.c0.offsetWidth, n.c1.offsetLeft, n.c1.offsetWidth];
      const tB = [PLATE.x + PLATE.w - 20 - 48, PLATE.y + 48];
      const tC = [SHEET.x + 20 + n.c1.offsetLeft + n.c1.offsetWidth / 2, SHEET.y + chips.offsetTop + 22];
      const tSend = [185, SHEET.y + SHEET.h - 20 - 28];
      return { ...n, cw, taps: [tB, tC, tSend] };
    };

    const setA = (p: ReturnType<typeof nodesA>, t: number, live: boolean) => {
      const sg = eOQ((t - A.seg) / 0.5);
      p.pl.style.transform = `translateX(${(sg * 94).toFixed(2)}px) scale(${(1 - 0.04 * press(t, TAPS_A[0])).toFixed(3)})`;
      p.sM.style.color = sg < 0.5 ? "#FFFFFF" : "";
      p.sY.style.color = sg >= 0.5 ? "#FFFFFF" : "";

      const lk = eOC((t - A.label) / 0.3);
      p.l0.style.opacity = String(1 - lk);
      p.l0.style.transform = `translateY(${-lk * 8}px)`;
      p.l1.style.opacity = String(lk);
      p.l1.style.transform = `translateY(${(1 - lk) * 8}px)`;
      p.cp0.style.display = lk < 0.5 ? "" : "none";
      p.cp1.style.display = lk < 0.5 ? "none" : "";

      p.n0.forEach((e, i) => {
        const k = eOQ((t - A.roll - i * 0.035) / 0.5);
        e.style.transform = `translateY(${(-k * 64).toFixed(2)}px)`;
        e.style.opacity = String(1 - k);
      });
      p.n1.forEach((e, i) => {
        const k = eOQ((t - A.rollIn - i * 0.035) / 0.5);
        e.style.transform = `translateY(${((1 - k) * 64).toFixed(2)}px)`;
        e.style.opacity = String(k);
      });

      const ck = eIOQ((t - A.chart) / 0.7);
      const v = MONTH.map((y, i) => lerp(y, YEAR[i], ck));
      const c = cpath(v);
      p.pt.setAttribute("d", c.d);
      p.ar.setAttribute("d", c.area);
      const mp = [lerp(c.P[MARK[0]][0], c.P[MARK[1]][0], ck), lerp(c.P[MARK[0]][1], c.P[MARK[1]][1], ck)];
      p.m1.setAttribute("cx", String(mp[0]));
      p.m1.setAttribute("cy", String(mp[1]));
      p.m2.setAttribute("cx", String(mp[0]));
      p.m2.setAttribute("cy", String(mp[1]));
      p.vl.setAttribute("x1", String(mp[0]));
      p.vl.setAttribute("x2", String(mp[0]));
      p.tip.style.left = mp[0] + "px";
      p.tip.style.top = mp[1] - 36 + "px";
      p.tp0.textContent = ck < 0.5 ? OVERVIEW.periods[0].tip : OVERVIEW.periods[1].tip;
      p.a0.style.opacity = String(1 - ck);
      p.a1.style.opacity = String(ck);

      const sk = eIOQ((t - A.search) / 0.62);
      p.sm.style.left = lerp(SEARCH_BOX.x0, SEARCH_BOX.x1, sk) + "px";
      p.sm.style.top = SEARCH_BOX.top + "px";
      p.sm.style.width = lerp(SEARCH_BOX.w0, SEARCH_BOX.w1, sk) + "px";
      p.sm.style.transform = `scale(${(1 - 0.06 * press(t, TAPS_A[1])).toFixed(3)})`;
      p.si.style.left = lerp(13, 16, sk) + "px";
      p.q.style.opacity = String(cl((sk - 0.6) / 0.4));
      p.can.style.opacity = String(cl((sk - 0.5) / 0.5));
      p.can.style.transform = `translateX(${(1 - eOC((sk - 0.4) / 0.6)) * 12}px)`;

      p.fade.forEach((e, i) => {
        const k = eOC((t - A.search - i * 0.03) / 0.42);
        e.style.opacity = String(1 - k);
        e.style.translate = `0 ${(-k * 10).toFixed(2)}px`;
        e.style.visibility = k >= 1 ? "hidden" : "";
      });

      const n = cl(Math.floor((t - A.type) / 0.1) + 1, 0, SEARCH.typed.length);
      p.qt.textContent = SEARCH.typed.slice(0, n);
      p.phd.style.display = n ? "none" : "";
      p.car.style.opacity = String(
        t < A.caret ? 0 : n > 0 && n < SEARCH.typed.length ? 1 : Math.floor((t - A.caret) / 0.5) % 2 ? 0 : 1
      );
      p.rows.forEach((e, i) => {
        const k = eOQ((t - A.results - i * 0.06) / 0.5);
        e.style.opacity = String(k);
        e.style.transform = `translateY(${((1 - k) * 14).toFixed(2)}px)`;
        e.style.filter = k > 0.99 ? "none" : `blur(${((1 - k) * 6).toFixed(2)}px)`;
      });
      p.hl.style.opacity = String(eOC((t - A.pick) / 0.12));
      p.rN.style.transform = `scale(${(1 - 0.02 * press(t, TAPS_A[2])).toFixed(3)})`;
      if (live) tapDot(p.td, t, TAPS_A, p.taps);
      else p.td.style.opacity = "0";
    };

    const setB = (p: ReturnType<typeof nodesB>, t: number, live: boolean) => {
      const op = eIOQ((t - B.open) / 0.62);
      const cls = eIOQ((t - B.close) / 0.6);
      const m = op * (1 - cls);
      Object.assign(p.mp.style, {
        left: lerp(PLATE.x, SHEET.x, m) + "px",
        top: lerp(PLATE.y, SHEET.y, m) + "px",
        width: lerp(PLATE.w, SHEET.w, m) + "px",
        height: lerp(PLATE.h, SHEET.h, m) + "px",
        borderRadius: lerp(PLATE.r, SHEET.r, m) + "px",
      });
      p.ov.style.opacity = String(m);
      const pcA = 1 - cl(m / 0.35);
      const scA = cl((m - 0.45) / 0.55);
      p.pc.style.opacity = String(pcA);
      p.sc2.style.opacity = String(scA);
      p.sc2.style.transform = `translateY(${((1 - scA) * 10).toFixed(2)}px)`;
      p.rb.style.transform = `scale(${(1 - 0.06 * press(t, TAPS_B[0])).toFixed(3)})`;

      const ck = eOQ((t - B.method) / 0.42);
      p.cpl.style.left = lerp(p.cw[0], p.cw[2], ck) + "px";
      p.cpl.style.width = lerp(p.cw[1], p.cw[3], ck) + "px";
      p.c0.style.color = ck < 0.5 ? "#FFFFFF" : "#111111";
      p.c1.style.color = ck >= 0.5 ? "#FFFFFF" : "#111111";

      const sk = eOQ((t - B.send) / 0.42);
      p.t0.style.transform = `translateY(${(-sk * 56).toFixed(2)}px)`;
      p.t1.style.transform = `translateY(${((1 - sk) * 56).toFixed(2)}px)`;
      p.sbt.style.transform = `scale(${(1 - 0.03 * press(t, TAPS_B[2])).toFixed(3)})`;

      const rq = eOC((t - B.done) / 0.4);
      p.ps0.style.opacity = String(1 - rq);
      p.ps1.style.opacity = String(rq);
      p.ps0.style.transform = `translateY(${-rq * 6}px)`;
      p.ps1.style.transform = `translateY(${(1 - rq) * 6}px)`;
      p.pi0.style.opacity = String(1 - rq);
      p.pi1.style.opacity = String(rq);
      const bq = eOQ((t - B.done) / 0.45);
      p.b0.style.transform = `translateY(${(-bq * 40).toFixed(2)}px)`;
      p.b1.style.transform = `translateY(${((1 - bq) * 40).toFixed(2)}px)`;
      p.sD.style.background = dueBar(rq);
      p.lgD.textContent = rq > 0.5 ? PROJECT.paidAfter : PROJECT.paid;
      if (live) tapDot(p.td, t, TAPS_B, p.taps);
      else p.td.style.opacity = "0";
    };

    const startCarousel = async () => {
      await Promise.race([
        document.fonts.load('500 16px "Host Grotesk"').catch(() => []),
        new Promise((r) => window.setTimeout(r, 1200)),
      ]);
      if (!alive) return;

      const phones = phoneEls.map((el) => {
        const i = Number(el.dataset.i);
        return i % 2 === 0
          ? { i, el, ty: 0 as const, a: nodesA(el) }
          : { i, el, ty: 1 as const, b: nodesB(el) };
      });

      const render = (T: number) => {
        const t = ((T % LOOP) + LOOP) % LOOP;
        for (const p of phones) {
          const lt = p.i < 0 ? 99 : p.i === 0 || p.i === 1 ? t : -1;
          if (p.ty) setB(p.b, lt, p.i === 1);
          else setA(p.a, lt, p.i === 0);
        }
        place(phones, t);
      };

      if (reduced) {
        render(1.6);
      } else {
        const t0 = performance.now();
        const tick = () => {
          if (!alive) return;
          render((performance.now() - t0) / 1000);
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      }
    };

    void startCarousel();

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  return (
    <section id="mobile-preview" className={s.section} aria-label="PayEven mobile flow preview">
      <div className={s.header}>
        <div>
          <h2 className={s.headerTitle}>Every trial, swap, and sweep on one quiet screen.</h2>
          <p className={s.headerSub}>
            Watch PayEven roll monthly savings into annual Stellar Yield, spot expiring 7-day trials, and sweep idle card balances with a single tap.
          </p>
        </div>
        <Link href="/dashboard" className={s.headerCta}>
          <span>Open Live Vault</span>
          <ArrowUpRight size={16} />
        </Link>
      </div>

      <div ref={fitRef} className={s.fit}>
        <div ref={stageRef} className={s.stage} role="img" aria-label="Nine-phone carousel preview of PayEven mobile savings, trial search, and one-tap yield sweep">
          <div className={s.scene}>
            <div ref={rowRef} className={s.row}>
              {PHONES.map((i) => (
                <div key={i} className={s.ph} data-i={i}>
                  {i % 2 === 0 ? <ScreenA /> : <ScreenB />}
                </div>
              ))}
            </div>
          </div>
          <div className={s.fog} />
          <canvas ref={grainRef} className={s.grain} width={480} height={270} />
        </div>
      </div>
    </section>
  );
}
