"use client";

import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { ArrowCounterClockwise, Check, LockKey } from "@phosphor-icons/react";
import {
  CardNetworkLogo,
  getCardColorTheme,
  RealisticCardChip,
  type CardNetwork,
} from "./CardNetworkLogo";

interface DemoPetal {
  id: string;
  label: string;
  service: string;
  last4: string;
  balance: string;
  due: string;
  network: CardNetwork;
  colorId: string;
}

const PETALS: DemoPetal[] = [
  {
    id: "airtel",
    label: "Airtel 5G WiFi",
    service: "Airtel DU",
    last4: "3340",
    balance: "₦50,000",
    due: "Jan 1",
    network: "verve",
    colorId: "crimson-spark",
  },
  {
    id: "spotify",
    label: "Spotify Family",
    service: "Spotify · 24d idle",
    last4: "4821",
    balance: "₦15,000",
    due: "Dec 9",
    network: "visa",
    colorId: "burnt-orange",
  },
  {
    id: "payroll",
    label: "Adobe Creative Cloud",
    service: "7-day free trial",
    last4: "5594",
    balance: "₦28,500",
    due: "1d left",
    network: "mastercard",
    colorId: "matte-obsidian",
  },
];

export function HeroCardPreview() {
  const reduceMotion = useReducedMotion();
  const [selected, setSelected] = useState<string>("spotify");
  const [swept, setSwept] = useState(false);

  const activePetal = PETALS.find((p) => p.id === selected) || PETALS[1];

  return (
    <div className="mx-auto w-full max-w-[460px]">
      {/* Mini Flower Fan Preview */}
      <div className="relative flex h-[250px] items-end justify-center">
        {PETALS.map((petal, idx) => {
          const theme = getCardColorTheme(petal.colorId);
          const isSelected = petal.id === selected;
          const isFrozen = petal.id === "spotify" && swept;
          const offset = idx - 1;

          return (
            <motion.button
              key={petal.id}
              type="button"
              onClick={() => setSelected(petal.id)}
              initial={reduceMotion ? false : { opacity: 0, y: 24, scale: 0.94 }}
              animate={{
                opacity: isFrozen && !isSelected ? 0.72 : 1,
                x: reduceMotion ? offset * 28 : offset * 74,
                y: isSelected ? -34 : Math.abs(offset) * 14,
                rotate: reduceMotion ? 0 : isSelected ? 0 : offset * 11,
                scale: isSelected ? 1.05 : 0.94,
              }}
              transition={
                reduceMotion
                  ? { duration: 0.15 }
                  : { type: "spring", duration: 0.46, bounce: 0.18 }
              }
              style={{
                background: theme.background,
                borderColor: isSelected ? "var(--pe-accent)" : theme.border,
                color: theme.textColor,
                zIndex: isSelected ? 20 : 10 + idx,
                transformOrigin: "50% 110%",
              }}
              className="absolute bottom-3 flex h-[176px] w-[280px] cursor-pointer flex-col justify-between rounded-2xl border p-5 text-left shadow-2xl shadow-black/25 select-none"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p
                    className="text-[11px] font-medium"
                    style={{ color: theme.mutedColor }}
                  >
                    {petal.service}
                  </p>
                  <p className="mt-0.5 text-sm font-semibold tracking-tight">
                    {petal.label}
                  </p>
                </div>
                <CardNetworkLogo network={petal.network} lightText />
              </div>

              <div className="flex items-center justify-between">
                <RealisticCardChip lightText={theme.lightText} />
                <span className="font-mono text-xs tracking-[0.14em] tabular-nums">
                  4291 •••• {petal.last4}
                </span>
              </div>

              <div className="flex items-end justify-between">
                <div>
                  <p
                    className="text-[10px]"
                    style={{ color: theme.mutedColor }}
                  >
                    Balance
                  </p>
                  <p className="font-mono text-base font-semibold tabular-nums">
                    {isFrozen ? "₦0" : petal.balance}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-black/30 px-2.5 py-0.5 text-[10px] font-semibold">
                  {isFrozen ? (
                    <>
                      <LockKey size={10} weight="bold" />
                      <span>Frozen</span>
                    </>
                  ) : (
                    <span>Due {petal.due}</span>
                  )}
                </span>
              </div>
            </motion.button>
          );
        })}
      </div>

      {/* Inline interactive action strip */}
      <div className="mt-4 flex flex-col gap-3 border-t border-[var(--pe-border)] pt-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs leading-relaxed text-[var(--pe-muted)]">
          {swept ? (
            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--pe-ink)]">
              <Check size={14} weight="bold" className="text-[var(--pe-accent)]" />
              Spotify frozen. Idle ₦15,000 swept into Multi-Chain Yield (Testnet).
            </span>
          ) : (
            `Viewing ${activePetal.label}. Click any card in the fan or test Freeze & Sweep.`
          )}
        </p>

        <button
          type="button"
          onClick={() => {
            setSelected("spotify");
            setSwept((prev) => !prev);
          }}
          className={`pe-press inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-semibold ${
            swept
              ? "border border-[var(--pe-border-strong)] text-[var(--pe-ink)] hover:bg-[var(--pe-subtle)]"
              : "bg-[var(--pe-accent)] text-[var(--pe-accent-ink)] hover:opacity-90"
          }`}
        >
          {swept ? (
            <>
              <ArrowCounterClockwise size={13} weight="bold" />
              <span>Reset</span>
            </>
          ) : (
            <span>Freeze &amp; Sweep</span>
          )}
        </button>
      </div>
    </div>
  );
}
