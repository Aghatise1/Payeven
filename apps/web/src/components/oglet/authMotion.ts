import type { BotSpec } from "./OgletAuthPage";

const INK_RGB = "21,18,28";
const rightEye = (m: BotSpec) => m.eyes[m.eyes.length - 1];
const sweatAt = (m: BotSpec): [number, number] => {
  const R = rightEye(m);
  return [R[0] + R[2] + 8, R[1] - R[2] - 4];
};
const heartAt = (m: BotSpec): [number, number] => [m.mouth[0] + m.mouth[2] + 16, m.mouth[1] - 6];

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

interface Mood {
  lookX: number;
  lookY: number;
  worry: number;
  joy: number;
  relief: number;
  errorKick: number;
  hopKick: number;
  shy: number;
}

export function startMotion(
  layer: HTMLDivElement,
  bots: readonly BotSpec[],
  moodRef: { current: Mood },
  reactToInput: { current: () => void },
) {
  const one = <E extends Element>(part: string, scope: ParentNode) =>
    scope.querySelector<E>(`[data-part="${part}"]`)!;

  function attr(el: Element, name: string, value: string) {
    if (el.getAttribute(name) !== value) el.setAttribute(name, value);
  }
  const rigs = bots.map((m) => {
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
  react();

  return () => {
    reactToInput.current = () => {};
    window.removeEventListener("resize", resize);
    window.removeEventListener("pointerdown", onPointerMove);
    cancelAnimationFrame(raf);
    window.removeEventListener("pointermove", onPointerMove);
  };
}
