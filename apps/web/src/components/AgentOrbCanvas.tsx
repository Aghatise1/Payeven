"use client";

import { useEffect, useRef, useState } from "react";

interface AgentOrbCanvasProps {
  accentHex?: string;
  thinking?: boolean;
  size?: number;
}

/**
 * Realistic 3D glass particle orb inspired by Agentix AI Chat + Apple Liquid Glass.
 * Renders a crisp high-DPI Fibonacci sphere immediately and animates rotation ONLY
 * while `thinking` is true or hovered (zero idle infinite loops).
 */
export function AgentOrbCanvas({
  accentHex = "#c7c7cd",
  thinking = false,
  size = 148,
}: AgentOrbCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
    const dpr = Math.min(coarsePointer ? 1.25 : 2, window.devicePixelRatio || 1);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);

    // Precompute 340 points on a unit Fibonacci sphere + orbital ribbon points
    const N = coarsePointer ? 144 : 260;
    const golden = Math.PI * (3 - Math.sqrt(5));
    const pts: Array<{ x: number; y: number; z: number; r: number; ribbon: boolean }> = [];
    for (let i = 0; i < N; i++) {
      const y = 1 - (i / (N - 1)) * 2;
      const rad = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = golden * i;
      pts.push({
        x: Math.cos(theta) * rad,
        y,
        z: Math.sin(theta) * rad,
        r: i % 5 === 0 ? 1.45 : 0.95,
        ribbon: Math.abs(Math.sin(theta * 2 + y * 3.1)) > 0.78,
      });
    }

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const shouldAnimate = (thinking || hovered) && !reduced && !coarsePointer;

    let raf = 0;
    let angle = 0.65;

    const drawFrame = (a: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      const cx = size / 2;
      const cy = size / 2;
      const radius = size * 0.39;

      // Soft translucent glass sphere interior
      const bgGrad = ctx.createRadialGradient(
        cx - radius * 0.28,
        cy - radius * 0.32,
        radius * 0.08,
        cx,
        cy,
        radius * 1.15
      );
      bgGrad.addColorStop(0, "rgba(255, 255, 255, 0.22)");
      bgGrad.addColorStop(0.42, `${accentHex}26`);
      bgGrad.addColorStop(0.84, "rgba(18, 18, 22, 0.52)");
      bgGrad.addColorStop(1, "rgba(10, 22, 18, 0)");

      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.06, 0, Math.PI * 2);
      ctx.fillStyle = bgGrad;
      ctx.fill();

      // Rotate & project 3D particle lattice
      const cosY = Math.cos(a);
      const sinY = Math.sin(a);
      const cosX = Math.cos(0.32);
      const sinX = Math.sin(0.32);

      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        const x1 = p.x * cosY - p.z * sinY;
        const z1 = p.x * sinY + p.z * cosY;
        const y2 = p.y * cosX - z1 * sinX;
        const z2 = p.y * sinX + z1 * cosX;

        const depth = (z2 + 1.35) / 2.35; // 0.15 .. 1.0
        const px = cx + x1 * radius;
        const py = cy + y2 * radius;
        const dotR = p.r * (0.65 + depth * 0.7);
        const alpha = (p.ribbon ? 0.92 : 0.42) * depth;

        ctx.beginPath();
        ctx.arc(px, py, dotR, 0, Math.PI * 2);
        ctx.fillStyle = p.ribbon
          ? `rgba(242, 242, 247, ${alpha.toFixed(3)})`
          : `${accentHex}${Math.round(Math.min(1, alpha) * 255)
              .toString(16)
              .padStart(2, "0")}`;
        ctx.fill();
      }

      // Outer Liquid Glass rim + top-left specular catchlight
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.02, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, radius * 0.97, Math.PI * 1.12, Math.PI * 1.56);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.48)";
      ctx.lineWidth = 1.5;
      ctx.lineCap = "round";
      ctx.stroke();
    };

    drawFrame(angle);

    if (shouldAnimate) {
      let last = performance.now();
      const tick = (now: number) => {
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        angle += dt * (thinking ? 1.55 : 0.48);
        drawFrame(angle);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }

    return () => cancelAnimationFrame(raf);
  }, [accentHex, thinking, hovered, size]);

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className="relative inline-flex items-center justify-center"
      style={{ width: size, height: size }}
    >
      <canvas
        ref={canvasRef}
        style={{ width: size, height: size }}
        aria-hidden="true"
        className="block select-none"
      />
    </div>
  );
}
