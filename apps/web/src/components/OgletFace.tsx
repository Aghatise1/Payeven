"use client";

import { useEffect, useRef } from "react";

export type OgletAgentId = "cookie" | "bean" | "pebble" | "sun" | "wobble";
export type BobMood =
  | "neutral"
  | "happy"
  | "listening"
  | "thinking"
  | "concerned";

interface OgletFaceProps {
  agent: OgletAgentId;
  size?: number;
  mood?: BobMood;
  /** Optional viewport coordinate to look at (e.g., composer/keyboard while typing). */
  lookAt?: { x: number; y: number } | null;
  className?: string;
  trackPointer?: boolean;
}

function renderMouthAndBrows(mood: BobMood, isCyclops: boolean) {
  if (mood === "happy") {
    return (
      <>
        <path
          d={isCyclops ? "M-6 9 Q0 16 6 9" : "M-7 6 Q0 14 7 6"}
          fill="none"
          stroke="#141218"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <ellipse cx="-12" cy="5" rx="3" ry="1.8" fill="#141218" opacity="0.14" />
        <ellipse cx="12" cy="5" rx="3" ry="1.8" fill="#141218" opacity="0.14" />
      </>
    );
  }
  if (mood === "thinking") {
    return (
      <circle
        cx="0"
        cy={isCyclops ? 12 : 9.5}
        r="2.4"
        fill="none"
        stroke="#141218"
        strokeWidth="2.1"
      />
    );
  }
  // Neutral, listening, or any other state: always a warm, friendly smile (never frowning/angry)
  return (
    <path
      d={isCyclops ? "M-5.5 9.5 Q0 15 5.5 9.5" : "M-6.5 6.5 Q0 13 6.5 6.5"}
      fill="none"
      stroke="#141218"
      strokeWidth="2.3"
      strokeLinecap="round"
    />
  );
}

/**
 * Expressive Bob SVG face.
 * Tracks pointer movement across ALL 5 Bob kinds, looks toward `lookAt` (e.g.
 * the composer/keyboard while typing), and adapts facial expression to `mood`.
 */
export function OgletFace({
  agent,
  size = 40,
  mood = "neutral",
  lookAt = null,
  className = "",
  trackPointer = true,
}: OgletFaceProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const pupils = svg.querySelectorAll<SVGCircleElement>("[data-pupil]");
    const movePupilsTo = (targetX: number, targetY: number) => {
      if (pupils.length === 0) return;
      const rect = svg.getBoundingClientRect();
      if (!rect.width) return;
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = targetX - cx;
      const dy = targetY - cy;
      const dist = Math.hypot(dx, dy) || 1;
      const reach = 3.0;
      const ox = (dx / dist) * Math.min(reach, dist / 42);
      const oy = (dy / dist) * Math.min(reach, dist / 42);
      pupils.forEach((p) => {
        const bx = Number(p.dataset.bx || 0);
        const by = Number(p.dataset.by || 0);
        p.setAttribute("cx", (bx + ox).toFixed(2));
        p.setAttribute("cy", (by + oy).toFixed(2));
      });
    };

    // If explicitly looking at a target (e.g. keyboard/composer) or thinking, position eyes immediately
    if (lookAt) {
      movePupilsTo(lookAt.x, lookAt.y);
    } else if (mood === "thinking") {
      const rect = svg.getBoundingClientRect();
      if (rect.width) {
        movePupilsTo(rect.left + rect.width + 120, rect.top - 90);
      }
    }

    if (!trackPointer) return;
    let visible = true;
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; });
    observer.observe(svg);
    let frame = 0;
    let point = { x: 0, y: 0 };
    const onMove = (event: PointerEvent) => {
      if (!visible || event.pointerType === "touch") return;
      point = { x: event.clientX, y: event.clientY };
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        movePupilsTo(point.x, point.y);
      });
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
    };
  }, [agent, lookAt, mood, trackPointer]);

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 64 64"
      width={size}
      height={size}
      data-mood={mood}
      data-bob={agent}
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {agent === "cookie" && (
        <g transform="translate(32 32)">
          <path
            d="M0-26 C6-28 11-23 16-21 C22-19 25-13 24-7 C27-2 26 5 22 10 C23 16 18 22 12 22 C7 26 0 27 -5 24 C-11 26 -18 23 -20 17 C-25 13 -27 6 -24 0 C-27-6 -24-13 -19-17 C-17-23 -10-26 -4-24 Z"
            fill="#F0B90B"
          />
          <circle cx="-8" cy="-4" r="6.5" fill="#FFFFFF" />
          <circle cx="8" cy="-4" r="6.2" fill="#FFFFFF" />
          <circle data-pupil="" data-bx="-8" data-by="-4" cx="-8" cy="-4" r="3.2" fill="#141218" />
          <circle data-pupil="" data-bx="8" data-by="-4" cx="8" cy="-4" r="3" fill="#141218" />
          {renderMouthAndBrows(mood, false)}
        </g>
      )}

      {agent === "bean" && (
        <g transform="translate(32 32)">
          <rect x="-18" y="-27" width="36" height="54" rx="18" fill="#1646F5" />
          <circle cx="-7" cy="-5" r="6.2" fill="#FFFFFF" />
          <circle cx="7" cy="-5" r="6.2" fill="#FFFFFF" />
          <circle data-pupil="" data-bx="-7" data-by="-5" cx="-7" cy="-5" r="3.1" fill="#141218" />
          <circle data-pupil="" data-bx="7" data-by="-5" cx="7" cy="-5" r="3.1" fill="#141218" />
          {renderMouthAndBrows(mood, false)}
        </g>
      )}

      {agent === "pebble" && (
        <g transform="translate(32 34)">
          <ellipse rx="27" ry="22" fill="#F2542D" />
          <circle cx="-8" cy="-4" r="6.8" fill="#FFFFFF" />
          <circle cx="9" cy="-4" r="6.8" fill="#FFFFFF" />
          <circle data-pupil="" data-bx="-8" data-by="-4" cx="-8" cy="-4" r="3.4" fill="#141218" />
          <circle data-pupil="" data-bx="9" data-by="-4" cx="9" cy="-4" r="3.4" fill="#141218" />
          {renderMouthAndBrows(mood, false)}
        </g>
      )}

      {agent === "sun" && (
        <g transform="translate(32 32)">
          <path
            d="M0-28 L8-14 L24-12 L14 0 L20 18 L5 14 L0 26 L-7 14 L-22 18 L-15 0 L-25-12 L-8-14 Z"
            fill="#A6A2FF"
            strokeLinejoin="round"
          />
          <circle cx="0" cy="-2" r="9" fill="#FFFFFF" />
          <circle data-pupil="" data-bx="0" data-by="-2" cx="0" cy="-2" r="4.5" fill="#141218" />
          {renderMouthAndBrows(mood, true)}
        </g>
      )}

      {agent === "wobble" && (
        <g transform="translate(32 33)">
          <path
            d="M-20-16 C-12-26 8-26 17-16 C27-8 27 8 18 17 C10 24 -8 25 -19 18 C-27 11 -27-7 -20-16 Z"
            fill="#E879B9"
          />
          <circle cx="-7" cy="-3" r="6.5" fill="#FFFFFF" />
          <circle cx="8" cy="-3" r="6.5" fill="#FFFFFF" />
          <circle data-pupil="" data-bx="-7" data-by="-3" cx="-7" cy="-3" r="3.2" fill="#141218" />
          <circle data-pupil="" data-bx="8" data-by="-3" cx="8" cy="-3" r="3.2" fill="#141218" />
          {renderMouthAndBrows(mood, false)}
        </g>
      )}
    </svg>
  );
}
