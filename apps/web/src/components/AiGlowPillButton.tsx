"use client";

import { motion, useReducedMotion } from "motion/react";
import { Sparkle } from "@phosphor-icons/react";

interface AiGlowPillButtonProps {
  label?: string;
  disabled?: boolean;
  onClick: () => void;
}

/**
 * Refined Apple Liquid Glass AI action button.
 * Zero idle looping glow animations — subtle specular border and crisp press feedback.
 */
export function AiGlowPillButton({
  label = "Ask AI",
  disabled = false,
  onClick,
}: AiGlowPillButtonProps) {
  const reduceMotion = useReducedMotion();
  const isScanning = disabled || label.toLowerCase().includes("scanning");

  return (
    <motion.button
      type="button"
      disabled={disabled}
      onClick={onClick}
      whileHover={reduceMotion || disabled ? undefined : { y: -1 }}
      whileTap={reduceMotion || disabled ? undefined : { scale: 0.97 }}
      transition={{ duration: 0.14, ease: [0.23, 1, 0.32, 1] }}
      className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--pe-accent)]/45 bg-[var(--pe-accent-soft)] px-2.5 text-xs font-semibold text-[var(--pe-ink)] transition-colors hover:border-[var(--pe-accent)] hover:bg-[var(--pe-accent)]/20 disabled:cursor-not-allowed disabled:opacity-60 sm:gap-2 sm:px-3.5"
    >
      <Sparkle
        size={14}
        weight="fill"
        className={`shrink-0 text-[var(--pe-accent)] ${
          isScanning && !reduceMotion ? "animate-spin" : ""
        }`}
      />
      <span className="whitespace-nowrap sm:hidden">
        {isScanning ? "Scanning..." : "Ask AI"}
      </span>
      <span className="hidden whitespace-nowrap sm:inline">{label}</span>
    </motion.button>
  );
}
