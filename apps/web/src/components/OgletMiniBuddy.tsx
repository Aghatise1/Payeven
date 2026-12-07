"use client";

import { useEffect, useRef } from "react";

/**
 * Playful Oglet mini-crew mascot (orange pebble + mustard cookie) whose googly
 * pupils smoothly track the cursor across the dashboard.
 */
export function OgletMiniBuddy({ className = "" }: { className?: string }) {
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const pupils = [...svg.querySelectorAll<SVGCircleElement>("[data-pupil]")];
    const onMove = (e: PointerEvent) => {
      const rect = svg.getBoundingClientRect();
      if (!rect.width) return;
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;
      const d = Math.hypot(dx, dy) || 1;
      const reach = 2.6;
      const ox = (dx / d) * Math.min(reach, d / 45);
      const oy = (dy / d) * Math.min(reach, d / 45);
      for (const p of pupils) {
        const bx = Number(p.dataset.bx || 0);
        const by = Number(p.dataset.by || 0);
        p.setAttribute("cx", (bx + ox).toFixed(2));
        p.setAttribute("cy", (by + oy).toFixed(2));
      }
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, []);

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 112 52"
      width="96"
      height="44"
      aria-hidden="true"
      className={className}
    >
      {/* Mustard cookie buddy */}
      <g transform="translate(30 34) rotate(-8)">
        <circle r="20" fill="#f2b705" />
        <circle cx="-6" cy="-4" r="6" fill="#ffffff" />
        <circle cx="7" cy="-5" r="5.5" fill="#ffffff" />
        <circle data-pupil="" data-bx="-6" data-by="-4" cx="-6" cy="-4" r="3" fill="#141218" />
        <circle data-pupil="" data-bx="7" data-by="-5" cx="7" cy="-5" r="2.8" fill="#141218" />
        <path
          d="M-4 6 Q1 10 6 6"
          fill="none"
          stroke="#141218"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </g>

      {/* Burnt-orange pebble buddy */}
      <g transform="translate(74 36) rotate(6)">
        <ellipse rx="24" ry="20" fill="#f2542d" />
        <circle cx="-7" cy="-4" r="6.5" fill="#ffffff" />
        <circle cx="8" cy="-5" r="6.5" fill="#ffffff" />
        <circle data-pupil="" data-bx="-7" data-by="-4" cx="-7" cy="-4" r="3.3" fill="#141218" />
        <circle data-pupil="" data-bx="8" data-by="-5" cx="8" cy="-5" r="3.3" fill="#141218" />
        <path
          d="M-5 6 Q1 11 7 6"
          fill="none"
          stroke="#141218"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
      </g>

      {/* Tiny sparkle */}
      <path
        d="M52 8V14M49 11H55"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        opacity="0.45"
      />
    </svg>
  );
}
