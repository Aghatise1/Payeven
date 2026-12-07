"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLayoutEffect, useRef, type CSSProperties } from "react";
import s from "./AiGlowShowcase.module.css";

const STAGE = 1080;
const RING = { x: 362.2, y: 489.1, w: 355.6, h: 101.8, r: 27.3 };
const LIGHT_BOX = { x: 240, y: 380, w: 600, h: 320 };
const SMOKE_CELL = 8;
const SMOKE_MARGIN = 64;
const SMOKE_RES = (STAGE + 2 * SMOKE_MARGIN) / SMOKE_CELL;
const LOOP = 10;
const LIGHT_CYCLE = 5;
const CORE_WIDTH = 5.5;
const LAYERS = [
  { part: "glow-wide", blur: 24, alpha: 0.93, rise: 6 },
  { part: "glow-mid", blur: 9, alpha: 0.91, rise: 0 },
  { part: "glow-near", blur: 2, alpha: 0.98, rise: 0 },
  { part: "glow-core", blur: 0, alpha: 0.29, rise: 0 },
] as const;

const CARDS = [
  { label: "Trials Caught", value: "14", delta: "+100%" },
  { label: "Yield APY", value: "14.5%", delta: "+4.2 pp" },
] as const;

const TAU = Math.PI * 2;
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const frac = (v: number) => v - Math.floor(v);
const smoothstep = (a: number, b: number, v: number) => {
  const k = clamp((v - a) / (b - a));
  return k * k * (3 - 2 * k);
};

function ringPoint(u: number): [number, number] {
  const { x, y, w, h, r } = RING;
  const a = w - 2 * r;
  const b = h - 2 * r;
  const q = (Math.PI * r) / 2;
  let d = (((u % 1) + 1) % 1) * (2 * a + 2 * b + 4 * q);
  const parts = [a, q, b, q, a, q, b, q];
  for (let k = 0; k < 8; k++) {
    if (d <= parts[k]) {
      if (k === 0) return [x + r + d, y];
      if (k === 2) return [x + w, y + r + d];
      if (k === 4) return [x + w - r - d, y + h];
      if (k === 6) return [x, y + h - r - d];
      const j = (k - 1) / 2;
      const cx = j < 2 ? x + w - r : x + r;
      const cy = j === 0 || j === 3 ? y + r : y + h - r;
      const ang = -Math.PI / 2 + (j * Math.PI) / 2 + d / r;
      return [cx + r * Math.cos(ang), cy + r * Math.sin(ang)];
    }
    d -= parts[k];
  }
  return [x + r, y];
}

function hash(ix: number, iy: number) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function noise(x: number, y: number) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const sy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = hash(ix, iy);
  const b = hash(ix + 1, iy);
  const c = hash(ix, iy + 1);
  const d = hash(ix + 1, iy + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

const SMOKE_OCTAVES = [
  { size: 180, weight: 1, drift: 110, turn: 0 },
  { size: 100, weight: 0.55, drift: 80, turn: 2.1 },
  { size: 52, weight: 0.25, drift: 50, turn: 4.2 },
] as const;
const SMOKE_WEIGHTS = SMOKE_OCTAVES.reduce((s, o) => s + o.weight, 0);

function star(cx: number, cy: number, rx: number, ry: number) {
  const k = 0.22;
  return (
    `M${cx} ${cy - ry}Q${cx + rx * k} ${cy - ry * k} ${cx + rx} ${cy}Q${cx + rx * k} ${cy + ry * k} ${cx} ${cy + ry}` +
    `Q${cx - rx * k} ${cy + ry * k} ${cx - rx} ${cy}Q${cx - rx * k} ${cy - ry * k} ${cx} ${cy - ry}Z`
  );
}

export function AiGlowShowcase() {
  const router = useRouter();
  const viewportRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;

    const fit = () => {
      const r = vp.getBoundingClientRect();
      vp.style.setProperty("--scale", String(Math.min(r.width, r.height) / STAGE));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(vp);

    let gone = false;
    let raf = 0;

    const init = async () => {
      try {
        const res = await fetch("/assets/light-map.png");
        if (!res.ok || gone) return;
        const bmp = await createImageBitmap(await res.blob(), {
          colorSpaceConversion: "none",
          premultiplyAlpha: "none",
        });
        const mapCanvas = document.createElement("canvas");
        mapCanvas.width = bmp.width;
        mapCanvas.height = bmp.height;
        const mg = mapCanvas.getContext("2d", { willReadFrequently: true });
        if (!mg || gone) {
          bmp.close();
          return;
        }
        mg.drawImage(bmp, 0, 0);
        bmp.close();
        const mapData = mg.getImageData(0, 0, mapCanvas.width, mapCanvas.height).data;
        const cols = mapCanvas.width;
        const rows = mapCanvas.height;

        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const smokeCanvas = vp.querySelector<HTMLCanvasElement>('[data-part="smoke"]')!;
        smokeCanvas.width = smokeCanvas.height = SMOKE_RES;
        const smokeCtx = smokeCanvas.getContext("2d")!;
        const smokeImg = smokeCtx.createImageData(SMOKE_RES, SMOKE_RES);

        const sharpCanvas = document.createElement("canvas");
        sharpCanvas.width = Math.round(LIGHT_BOX.w * dpr);
        sharpCanvas.height = Math.round(LIGHT_BOX.h * dpr);
        const sharp = sharpCanvas.getContext("2d")!;

        const layers = LAYERS.map((l) => {
          const c = vp.querySelector<HTMLCanvasElement>(`[data-part="${l.part}"]`)!;
          c.width = sharpCanvas.width;
          c.height = sharpCanvas.height;
          c.style.filter = l.blur ? `blur(${l.blur}px)` : "none";
          c.style.opacity = String(l.alpha);
          if (l.rise) c.style.translate = `0 ${-l.rise}px`;
          return c.getContext("2d")!;
        });

        const ends = Array.from({ length: cols }, (_, i) => [
          ringPoint((i - 0.75) / cols).map((v, k) => v - (k ? LIGHT_BOX.y : LIGHT_BOX.x)),
          ringPoint((i + 0.75) / cols).map((v, k) => v - (k ? LIGHT_BOX.y : LIGHT_BOX.x)),
        ]);

        const paintSmoke = (t: number, fade: number) => {
          const mean = 13.6 + 2 * Math.cos((TAU * (t - 1)) / LOOP);
          const offs = SMOKE_OCTAVES.map((o, k) => {
            const a = (TAU * t) / LOOP + o.turn;
            return {
              k: 1 / o.size,
              w: o.weight / SMOKE_WEIGHTS,
              ox: o.drift * Math.cos(a) + 1000 * k,
              oy: o.drift * Math.sin(a),
            };
          });
          const px = smokeImg.data;
          for (let j = 0; j < SMOKE_RES; j++) {
            const y = (j + 0.5) * SMOKE_CELL - SMOKE_MARGIN;
            for (let i = 0; i < SMOKE_RES; i++) {
              const x = (i + 0.5) * SMOKE_CELL - SMOKE_MARGIN;
              let n = 0;
              for (const o of offs) n += o.w * noise((x + o.ox) * o.k, (y + o.oy) * o.k);
              const v = fade * (mean + 28 * (n - 0.5) + (0.5 * (x - STAGE / 2)) / 100);
              const p = (j * SMOKE_RES + i) * 4;
              px[p] = px[p + 1] = px[p + 2] = v;
              px[p + 3] = 255;
            }
          }
          smokeCtx.putImageData(smokeImg, 0, 0);
        };

        const render = (t: number) => {
          const loopT = t >= LOOP ? t % LOOP : t;
          paintSmoke(loopT, t >= LOOP ? 1 : smoothstep(0.2, 1.0, t));

          const phase = frac(t / LIGHT_CYCLE);
          const f = phase * rows;
          const r0 = Math.floor(f) % rows;
          const r1 = (r0 + 1) % rows;
          const k = f - Math.floor(f);

          sharp.setTransform(dpr, 0, 0, dpr, 0, 0);
          sharp.clearRect(0, 0, LIGHT_BOX.w, LIGHT_BOX.h);
          sharp.lineWidth = CORE_WIDTH;
          sharp.lineCap = "butt";

          for (let i = 0; i < cols; i++) {
            const a = (r0 * cols + i) * 4;
            const b = (r1 * cols + i) * 4;
            const r = mapData[a] + (mapData[b] - mapData[a]) * k;
            const g = mapData[a + 1] + (mapData[b + 1] - mapData[a + 1]) * k;
            const bl = mapData[a + 2] + (mapData[b + 2] - mapData[a + 2]) * k;
            const [p, q] = ends[i];
            sharp.strokeStyle = `rgb(${r.toFixed(1)} ${g.toFixed(1)} ${bl.toFixed(1)})`;
            sharp.beginPath();
            sharp.moveTo(p[0], p[1]);
            sharp.lineTo(q[0], q[1]);
            sharp.stroke();
          }

          for (const g of layers) {
            g.setTransform(1, 0, 0, 1, 0, 0);
            g.clearRect(0, 0, g.canvas.width, g.canvas.height);
            g.drawImage(sharpCanvas, 0, 0);
          }
        };

        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (reduced) {
          render(LOOP + 1.2);
          return;
        }
        const t0 = performance.now();
        const tick = () => {
          if (gone) return;
          render((performance.now() - t0) / 1000);
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      } catch {
        // Silent fallback if canvas/bitmap fails
      }
    };

    void init();

    return () => {
      gone = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  return (
    <section id="ai-guard" className={s.section} aria-label="PayEven AI Guard">
      <div className={s.inner}>
        <div className={s.copyCol}>
          <span className={s.eyebrow}>Autonomous Agent Engine</span>
          <h2 className={s.title}>One button to hunt idle subscriptions &amp; expiring trials.</h2>
          <p className={s.desc}>
            PayEven AI inspects every connected app, catches 3-day and 7-day free trials before billing hits, recommends cheaper Nigerian and global swaps, and sweeps idle card balances directly into Stellar Yield.
          </p>
          <div className={s.actions}>
            <Link href="/dashboard?tab=alerts" className={s.ctaPrimary}>
              Open AI Alerts
            </Link>
            <Link href="/login" className={s.ctaGhost}>
              Try Pip Sign-In
            </Link>
            <Link href="/signup" className={s.ctaGhost}>
              Try Oglet Sign-Up
            </Link>
          </div>
        </div>

        <div ref={viewportRef} className={s.viewport}>
          <div className={s.stage}>
            <canvas className={s.smoke} data-part="smoke" aria-hidden="true" />
            <div className={s.panel} />
            <div className={s.content}>
              <div className={s.divider} />
              <div className={s.select}>
                <svg className={s.icons} viewBox="384 707 335 76" aria-hidden="true">
                  <rect x="411.7" y="732.1" width="24.1" height="22.2" rx="4.6" />
                  <path d="M411.7 738.6H435.8M417.6 726.8V734.4M430 726.8V734.4" />
                  <path d="M675.4 740.4L683.4 748.4L691.4 740.4" />
                </svg>
                <span className={s.period}>Last 30 days</span>
              </div>
              {CARDS.map((c, i) => (
                <div
                  key={c.label}
                  className={s.card}
                  style={{ "--i": i - (CARDS.length - 1) } as CSSProperties}
                />
              ))}
            </div>
            <div className={s.texts}>
              {CARDS.map((c, i) => (
                <div
                  key={c.label}
                  className={s.cardText}
                  style={{ "--i": i - (CARDS.length - 1) } as CSSProperties}
                >
                  <span className={s.cardLabel}>{c.label}</span>
                  <span className={s.cardValue}>{c.value}</span>
                  <span className={s.cardDelta}>{c.delta}</span>
                </div>
              ))}
            </div>

            <canvas className={s.light} data-part="glow-wide" aria-hidden="true" />
            <canvas className={s.light} data-part="glow-mid" aria-hidden="true" />
            <div className={s.fill} aria-hidden="true" />
            <canvas className={s.light} data-part="glow-near" aria-hidden="true" />
            <canvas className={s.light} data-part="glow-core" aria-hidden="true" />

            <button
              type="button"
              className={s.button}
              onClick={() => router.push("/dashboard?tab=alerts")}
              aria-label="Run PayEven AI scan"
            >
              <svg className={s.spark} viewBox="363 490 353 99" aria-hidden="true">
                <path d={star(419.3, 540.1, 16, 16.2)} fill="var(--spark-big)" />
                <path d={star(434.6, 524.6, 6.8, 7.2)} fill="var(--spark-small)" />
              </svg>
              <span className={s.label}>Scan with AI</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
