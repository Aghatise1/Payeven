"use client";

import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  Check,
  Clock,
  Copy,
  Eye,
  EyeSlash,
  FlowerLotus,
  Lightning,
  LockKey,
  LockKeyOpen,
  Sparkle,
  SquaresFour,
  Trash,
} from "@phosphor-icons/react";
import { formatNgn, type VirtualSubCard } from "@payfair/shared";
import {
  CARD_COLOR_THEMES,
  CardNetworkLogo,
  getCardColorTheme,
  inferDefaultCardColor,
  inferDefaultCardNetwork,
  RealisticCardChip,
  type CardNetwork,
} from "./CardNetworkLogo";

export interface CardStylePreference {
  colorId: string;
  network: CardNetwork;
}

interface CardFlowerDeckProps {
  cards: VirtualSubCard[];
  ownerName: string;
  busy: boolean;
  cardStyles: Record<string, CardStylePreference>;
  onUpdateCardStyle: (cardId: string, next: Partial<CardStylePreference>) => void;
  onRequestCancelWithMemo: (card: VirtualSubCard) => void;
  onUnfreeze: (cardId: string) => void;
  onSimulateCharge: (card: VirtualSubCard) => void;
  onRequestDelete: (card: VirtualSubCard) => void;
}

function formatShortDate(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00`);
  return Number.isNaN(d.getTime())
    ? isoDate
    : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function CardFlowerDeck({
  cards,
  ownerName,
  busy,
  cardStyles,
  onUpdateCardStyle,
  onRequestCancelWithMemo,
  onUnfreeze,
  onSimulateCharge,
  onRequestDelete,
}: CardFlowerDeckProps) {
  const reduceMotion = useReducedMotion();
  const [viewMode, setViewMode] = useState<"spiral" | "grid">("spiral");
  const [selectedId, setSelectedId] = useState<string>(cards[0]?.id || "");
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [infoTab, setInfoTab] = useState<"details" | "general">("details");
  const [revealSensitive, setRevealSensitive] = useState(false);
  const [copiedPan, setCopiedPan] = useState(false);

  const selectedCard =
    cards.find((c) => c.id === selectedId) || cards[0] || null;

  function resolveStyle(card: VirtualSubCard): CardStylePreference {
    const saved = cardStyles[card.id];
    return {
      colorId:
        saved?.colorId ||
        inferDefaultCardColor(card.linkedService, card.slotIndex),
      network:
        saved?.network ||
        inferDefaultCardNetwork(card.linkedService, card.slotIndex),
    };
  }

  function handleCopyPan(pan: string) {
    navigator.clipboard?.writeText(pan.replace(/\s+/g, ""));
    setCopiedPan(true);
    window.setTimeout(() => setCopiedPan(false), 1400);
  }

  if (cards.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-[var(--pe-border-strong)] p-12 text-center">
        <p className="text-sm font-medium">No virtual cards yet</p>
        <p className="mt-1 text-xs text-[var(--pe-muted)]">
          Create your first custom Verve, Mastercard, Visa, or Amex card above.
        </p>
      </div>
    );
  }

  const activeStyle = selectedCard ? resolveStyle(selectedCard) : null;
  const activeTheme = activeStyle
    ? getCardColorTheme(activeStyle.colorId)
    : CARD_COLOR_THEMES[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">
            Click any card in the spiral fan to inspect balance, CVV, and free-trial guard
          </h2>
          <p className="mt-0.5 text-xs text-[var(--pe-muted)]">
            {cards.length} of 10 physical-finish cards active on your Standard plan
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setViewMode("spiral")}
            className={`pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 font-medium ${
              viewMode === "spiral"
                ? "bg-[var(--pe-invert-bg)] text-[var(--pe-invert-ink)]"
                : "text-[var(--pe-muted)] hover:text-[var(--pe-ink)]"
            }`}
          >
            <FlowerLotus size={14} weight="bold" />
            <span>Spiral Fan</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode("grid")}
            className={`pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 font-medium ${
              viewMode === "grid"
                ? "bg-[var(--pe-invert-bg)] text-[var(--pe-invert-ink)]"
                : "text-[var(--pe-muted)] hover:text-[var(--pe-ink)]"
            }`}
          >
            <SquaresFour size={14} weight="bold" />
            <span>Grid</span>
          </button>
        </div>
      </div>

      {/* SPIRAL CASCADE FAN (Inspired by the red metallic spiral reference) */}
      {viewMode === "spiral" && (
        <div className="relative overflow-hidden rounded-2xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] px-4 pt-8 pb-6 sm:px-8">
          <div className="relative mx-auto hidden h-[330px] w-full max-w-[860px] items-center justify-center md:flex">
            {cards.map((card, index) => {
              const stylePref = resolveStyle(card);
              const theme = getCardColorTheme(stylePref.colorId);
              const isSelected = selectedCard?.id === card.id;
              const isHovered = hoveredId === card.id;
              const isFrozen = card.status === "FROZEN";

              const mid = (cards.length - 1) / 2;
              const offset = index - mid;
              const spreadX = cards.length > 6 ? 68 : 96;
              const angleStep = cards.length > 6 ? 7.5 : 11;

              // Spiral arc: progressive vertical drop + rotation mirroring the crimson spiral fan
              const baseX = reduceMotion ? offset * 100 : offset * spreadX;
              const baseY = reduceMotion ? 0 : offset * offset * 9 - 8;
              const baseRotate = reduceMotion ? 0 : offset * angleStep;

              const targetY = isSelected
                ? baseY - 38
                : isHovered
                  ? baseY - 18
                  : baseY;
              const targetScale = isSelected ? 1.07 : isHovered ? 1.03 : 0.94;
              const targetRotate = isSelected ? 0 : baseRotate;

              return (
                <motion.button
                  key={card.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(card.id);
                    setRevealSensitive(false);
                  }}
                  onMouseEnter={() => setHoveredId(card.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  initial={
                    reduceMotion
                      ? false
                      : { opacity: 0, y: 40, scale: 0.9, rotate: -14 }
                  }
                  animate={{
                    opacity: isFrozen && !isSelected ? 0.78 : 1,
                    x: baseX,
                    y: targetY,
                    rotate: targetRotate,
                    scale: targetScale,
                  }}
                  transition={
                    reduceMotion
                      ? { duration: 0.15 }
                      : { type: "spring", duration: 0.5, bounce: 0.18 }
                  }
                  style={{
                    backgroundImage: `${theme.specular}, ${theme.background}`,
                    borderColor: isSelected
                      ? "var(--pe-accent)"
                      : theme.border,
                    color: theme.textColor,
                    zIndex: isSelected ? 35 : isHovered ? 28 : 10 + index,
                    transformOrigin: "50% 115%",
                  }}
                  className="absolute flex h-[178px] w-[284px] cursor-pointer flex-col justify-between overflow-hidden rounded-2xl border p-4 text-left shadow-2xl shadow-black/30 select-none"
                >
                  {/* Subtle pebbled texture overlay */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 opacity-30"
                    style={{
                      backgroundImage:
                        "radial-gradient(rgba(255,255,255,0.14) 0.75px, transparent 0)",
                      backgroundSize: "3px 3px",
                    }}
                  />

                  <div className="relative z-10 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p
                        className="truncate text-[11px] font-medium"
                        style={{ color: theme.mutedColor }}
                      >
                        {card.isFreeTrial
                          ? `${card.trialDaysTotal ?? 7}d Free Trial`
                          : card.linkedService}
                      </p>
                      <p className="truncate text-sm font-semibold tracking-tight">
                        {card.label}
                      </p>
                    </div>
                    <CardNetworkLogo
                      network={stylePref.network}
                      lightText={theme.lightText}
                    />
                  </div>

                  <div className="relative z-10 flex items-center justify-between">
                    <RealisticCardChip
                      lightText={theme.lightText}
                      showContactless
                    />
                    <span className="font-mono text-xs tracking-[0.12em] tabular-nums">
                      •••• {card.last4}
                    </span>
                  </div>

                  <div className="relative z-10 flex items-end justify-between">
                    <div>
                      <p
                        className="text-[10px]"
                        style={{ color: theme.mutedColor }}
                      >
                        Balance
                      </p>
                      <p className="font-mono text-sm font-semibold tabular-nums">
                        {formatNgn(card.allocatedBalanceNgn)}
                      </p>
                    </div>
                    <span
                      className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                      style={{
                        backgroundColor: isFrozen
                          ? "rgba(0,0,0,0.48)"
                          : "rgba(0,0,0,0.24)",
                        color: "#FFFFFF",
                      }}
                    >
                      {isFrozen
                        ? "Canceled"
                        : card.isFreeTrial
                          ? `Ends in ${card.trialDaysRemaining ?? 1}d`
                          : card.status === "AT_RISK"
                            ? `${card.activity.daysInactive}d idle`
                            : "Active"}
                    </span>
                  </div>
                </motion.button>
              );
            })}
          </div>

          {/* Mobile clean stacked card selector */}
          <div className="flex flex-col gap-2.5 md:hidden">
            {cards.map((card) => {
              const stylePref = resolveStyle(card);
              const theme = getCardColorTheme(stylePref.colorId);
              const isSelected = selectedCard?.id === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(card.id);
                    setRevealSensitive(false);
                  }}
                  style={{
                    backgroundImage: `${theme.specular}, ${theme.background}`,
                    borderColor: isSelected
                      ? "var(--pe-accent)"
                      : theme.border,
                    color: theme.textColor,
                  }}
                  className="pe-press flex w-full cursor-pointer items-center justify-between rounded-xl border px-4 py-3 text-left"
                >
                  <div>
                    <p className="text-sm font-semibold">{card.label}</p>
                    <p
                      className="font-mono text-xs"
                      style={{ color: theme.mutedColor }}
                    >
                      •••• {card.last4} · {formatNgn(card.allocatedBalanceNgn)}
                      {card.isFreeTrial
                        ? ` · ${card.trialDaysTotal ?? 7}d trial`
                        : ""}
                    </p>
                  </div>
                  <CardNetworkLogo
                    network={stylePref.network}
                    lightText={theme.lightText}
                  />
                </button>
              );
            })}
          </div>

          {/* Quick petal pills below the spiral */}
          <div className="relative z-40 mt-2 hidden flex-wrap items-center justify-center gap-2 md:flex">
            {cards.map((card) => {
              const stylePref = resolveStyle(card);
              const theme = getCardColorTheme(stylePref.colorId);
              const active = selectedCard?.id === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(card.id);
                    setRevealSensitive(false);
                  }}
                  className={`pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                    active
                      ? "border-[var(--pe-accent)] bg-[var(--pe-card)] text-[var(--pe-ink)]"
                      : "border-[var(--pe-border)] text-[var(--pe-muted)] hover:text-[var(--pe-ink)]"
                  }`}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: theme.swatch }}
                  />
                  <span>{card.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* GRID VIEW */}
      {viewMode === "grid" && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {cards.map((card) => {
            const stylePref = resolveStyle(card);
            const theme = getCardColorTheme(stylePref.colorId);
            const isSelected = selectedCard?.id === card.id;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => {
                  setSelectedId(card.id);
                  setRevealSensitive(false);
                }}
                style={{
                  backgroundImage: `${theme.specular}, ${theme.background}`,
                  borderColor: isSelected ? "var(--pe-accent)" : theme.border,
                  color: theme.textColor,
                }}
                className="pe-press relative flex h-[176px] cursor-pointer flex-col justify-between overflow-hidden rounded-2xl border p-4 text-left"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p
                      className="truncate text-[11px]"
                      style={{ color: theme.mutedColor }}
                    >
                      {card.isFreeTrial
                        ? `${card.trialDaysTotal ?? 7}d Free Trial`
                        : card.linkedService}
                    </p>
                    <p className="truncate text-sm font-semibold">
                      {card.label}
                    </p>
                  </div>
                  <CardNetworkLogo
                    network={stylePref.network}
                    lightText={theme.lightText}
                  />
                </div>
                <RealisticCardChip lightText={theme.lightText} showContactless />
                <div className="flex items-end justify-between">
                  <div>
                    <p
                      className="font-mono text-xs"
                      style={{ color: theme.mutedColor }}
                    >
                      •••• {card.last4}
                    </p>
                    <p className="mt-0.5 font-mono text-base font-semibold tabular-nums">
                      {formatNgn(card.allocatedBalanceNgn)}
                    </p>
                  </div>
                  <span className="rounded-full bg-black/30 px-2.5 py-0.5 text-[11px] font-medium text-white">
                    {card.status === "FROZEN"
                      ? "Canceled"
                      : card.isFreeTrial
                        ? `Ends ${card.trialDaysRemaining ?? 1}d`
                        : "Active"}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* POP-OUT SELECTED CARD INSPECTOR */}
      <AnimatePresence mode="wait">
        {selectedCard && activeStyle && (
          <motion.section
            key={selectedCard.id}
            initial={reduceMotion ? false : { opacity: 0, y: 10, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: -6, scale: 0.99 }}
            transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
            aria-label="Selected card details"
            className="grid grid-cols-1 gap-6 rounded-2xl border border-[var(--pe-border-strong)] bg-[var(--pe-card)] p-5 sm:p-6 lg:grid-cols-12"
          >
            {/* Left: Physical Card Preview + Finish Swatches */}
            <div className="lg:col-span-5">
              <div
                style={{
                  backgroundImage: `${activeTheme.specular}, ${activeTheme.background}`,
                  borderColor: activeTheme.border,
                  color: activeTheme.textColor,
                }}
                className="relative flex min-h-[214px] flex-col justify-between overflow-hidden rounded-2xl border p-5 shadow-xl shadow-black/20"
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 opacity-30"
                  style={{
                    backgroundImage:
                      "radial-gradient(rgba(255,255,255,0.14) 0.75px, transparent 0)",
                    backgroundSize: "3px 3px",
                  }}
                />
                <div className="relative z-10 flex items-start justify-between gap-3">
                  <div>
                    <p
                      className="text-xs font-medium"
                      style={{ color: activeTheme.mutedColor }}
                    >
                      PayEven · Card{" "}
                      {String(selectedCard.slotIndex).padStart(2, "0")}/10
                    </p>
                    <h3 className="mt-0.5 text-lg font-semibold tracking-tight">
                      {selectedCard.label}
                    </h3>
                  </div>
                  <CardNetworkLogo
                    network={activeStyle.network}
                    lightText={activeTheme.lightText}
                  />
                </div>

                <div className="relative z-10 my-5 flex items-center justify-between gap-2">
                  <RealisticCardChip
                    lightText={activeTheme.lightText}
                    showContactless
                  />
                  <p className="font-mono text-sm tracking-[0.12em] tabular-nums">
                    {revealSensitive
                      ? selectedCard.fullPseudoPan
                      : selectedCard.maskedPan}
                  </p>
                </div>

                <div className="relative z-10 flex items-end justify-between text-xs">
                  <div>
                    <p
                      className="text-[10px]"
                      style={{ color: activeTheme.mutedColor }}
                    >
                      Cardholder
                    </p>
                    <p className="mt-0.5 font-medium">{ownerName}</p>
                  </div>
                  <div className="flex items-center gap-4 font-mono tabular-nums">
                    <div>
                      <p
                        className="text-[10px]"
                        style={{ color: activeTheme.mutedColor }}
                      >
                        Expires
                      </p>
                      <p className="mt-0.5">{selectedCard.expiry}</p>
                    </div>
                    <div>
                      <p
                        className="text-[10px]"
                        style={{ color: activeTheme.mutedColor }}
                      >
                        CVV
                      </p>
                      <p className="mt-0.5">
                        {revealSensitive ? selectedCard.cvv : "•••"}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-[var(--pe-muted)]">
                  Card finish
                </span>
                <div className="flex items-center gap-2">
                  {CARD_COLOR_THEMES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() =>
                        onUpdateCardStyle(selectedCard.id, { colorId: t.id })
                      }
                      aria-label={`Set card finish to ${t.name}`}
                      title={t.name}
                      className={`pe-press h-5 w-5 cursor-pointer rounded-full border-2 ${
                        activeStyle.colorId === t.id
                          ? "scale-110 border-[var(--pe-accent)]"
                          : "border-[var(--pe-border-strong)]"
                      }`}
                      style={{ backgroundColor: t.swatch }}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Right: Balance, Free Trial, Cheaper Alt, Memo & General Info / CVV */}
            <div className="flex flex-col justify-between lg:col-span-7">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--pe-border)] pb-3.5">
                  <div className="flex items-center gap-1 rounded-lg bg-[var(--pe-subtle)] p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setInfoTab("details")}
                      className={`pe-press cursor-pointer rounded-md px-3 py-1.5 font-medium ${
                        infoTab === "details"
                          ? "bg-[var(--pe-card)] text-[var(--pe-ink)]"
                          : "text-[var(--pe-muted)] hover:text-[var(--pe-ink)]"
                      }`}
                    >
                      Balance &amp; Plan
                    </button>
                    <button
                      type="button"
                      onClick={() => setInfoTab("general")}
                      className={`pe-press cursor-pointer rounded-md px-3 py-1.5 font-medium ${
                        infoTab === "general"
                          ? "bg-[var(--pe-card)] text-[var(--pe-ink)]"
                          : "text-[var(--pe-muted)] hover:text-[var(--pe-ink)]"
                      }`}
                    >
                      General Info &amp; CVV
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setRevealSensitive((v) => !v)}
                      className="pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--pe-border-strong)] px-2.5 py-1.5 text-xs font-medium hover:bg-[var(--pe-subtle)]"
                    >
                      {revealSensitive ? (
                        <EyeSlash size={14} />
                      ) : (
                        <Eye size={14} />
                      )}
                      <span>{revealSensitive ? "Hide CVV" : "Reveal CVV"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopyPan(selectedCard.fullPseudoPan)}
                      className="pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--pe-border-strong)] px-2.5 py-1.5 text-xs font-medium hover:bg-[var(--pe-subtle)]"
                    >
                      {copiedPan ? <Check size={14} /> : <Copy size={14} />}
                      <span>{copiedPan ? "Copied" : "Copy PAN"}</span>
                    </button>
                  </div>
                </div>

                {infoTab === "details" ? (
                  <div className="mt-4 space-y-4">
                    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                      <div>
                        <p className="text-xs text-[var(--pe-muted)]">
                          Card balance
                        </p>
                        <p className="mt-1 font-mono text-2xl font-semibold tabular-nums">
                          {formatNgn(selectedCard.allocatedBalanceNgn)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-[var(--pe-muted)]">
                          Monthly debit
                        </p>
                        <p className="mt-1 font-mono text-lg font-semibold tabular-nums">
                          {formatNgn(selectedCard.monthlyBudgetNgn)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-[var(--pe-muted)]">
                          Next billing
                        </p>
                        <p className="mt-1 font-mono text-base font-medium tabular-nums">
                          {formatShortDate(selectedCard.nextBillingDate)}
                        </p>
                      </div>
                    </div>

                    {/* Free Trial Warning Banner */}
                    {selectedCard.isFreeTrial &&
                      selectedCard.status !== "FROZEN" && (
                        <div className="flex items-start gap-2.5 rounded-xl border border-[var(--pe-accent)]/40 bg-[var(--pe-accent-soft)] p-3 text-xs">
                          <Clock
                            size={16}
                            weight="bold"
                            className="mt-0.5 shrink-0 text-[var(--pe-accent)]"
                          />
                          <div>
                            <p className="font-semibold text-[var(--pe-ink)]">
                              {selectedCard.trialDaysTotal ?? 7}-day free trial
                              ends in {selectedCard.trialDaysRemaining ?? 1}{" "}
                              day(s)
                            </p>
                            <p className="mt-0.5 text-[var(--pe-muted)]">
                              Cancel with a memo now to block the{" "}
                              {formatNgn(selectedCard.monthlyBudgetNgn)} charge,
                              or turn on Turbo Mode to auto-cancel expiring
                              trials.
                            </p>
                          </div>
                        </div>
                      )}

                    {/* Cheaper Alternative Recommendation */}
                    {selectedCard.cheaperAlternative && (
                      <div className="flex items-start gap-2.5 rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-3 text-xs">
                        <Sparkle
                          size={15}
                          weight="fill"
                          className="mt-0.5 shrink-0 text-[var(--pe-accent)]"
                        />
                        <div>
                          <p className="font-medium">
                            Cheaper alternative:{" "}
                            <strong>
                              {selectedCard.cheaperAlternative.name}
                            </strong>{" "}
                            (
                            {selectedCard.cheaperAlternative.monthlyPriceNgn ===
                            0
                              ? "Free"
                              : `${formatNgn(selectedCard.cheaperAlternative.monthlyPriceNgn)}/mo`}
                            )
                          </p>
                          <p className="mt-0.5 text-[var(--pe-muted)]">
                            Saves{" "}
                            {formatNgn(
                              selectedCard.cheaperAlternative.annualSavingsNgn
                            )}
                            /yr. {selectedCard.cheaperAlternative.note}
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Saved Cancellation Memo */}
                    {selectedCard.cancellationMemo && (
                      <div className="rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] px-3.5 py-2.5 text-xs">
                        <span className="text-[var(--pe-muted)]">
                          Logged cancellation memo:{" "}
                        </span>
                        <span className="font-medium">
                          &ldquo;{selectedCard.cancellationMemo}&rdquo;
                        </span>
                      </div>
                    )}
                  </div>
                ) : (
                  <dl className="mt-4 divide-y divide-[var(--pe-border)] text-xs">
                    <div className="flex items-center justify-between py-2.5">
                      <dt className="text-[var(--pe-muted)]">Card number</dt>
                      <dd className="font-mono tabular-nums">
                        {revealSensitive
                          ? selectedCard.fullPseudoPan
                          : selectedCard.maskedPan}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <dt className="text-[var(--pe-muted)]">
                        Security code (CVV)
                      </dt>
                      <dd className="font-mono tabular-nums">
                        {revealSensitive ? selectedCard.cvv : "•••"}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <dt className="text-[var(--pe-muted)]">Expiry date</dt>
                      <dd className="font-mono tabular-nums">
                        {selectedCard.expiry}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <dt className="text-[var(--pe-muted)]">Network</dt>
                      <dd className="flex flex-wrap items-center gap-1.5">
                        {(
                          ["verve", "mastercard", "visa", "amex"] as CardNetwork[]
                        ).map((net) => (
                          <button
                            key={net}
                            type="button"
                            onClick={() =>
                              onUpdateCardStyle(selectedCard.id, {
                                network: net,
                              })
                            }
                            className={`cursor-pointer rounded border px-2 py-0.5 text-[11px] capitalize ${
                              activeStyle.network === net
                                ? "border-[var(--pe-accent)] bg-[var(--pe-accent-soft)] font-semibold text-[var(--pe-ink)]"
                                : "border-[var(--pe-border)] text-[var(--pe-muted)]"
                            }`}
                          >
                            {net}
                          </button>
                        ))}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <dt className="text-[var(--pe-muted)]">Issuer</dt>
                      <dd className="font-mono text-[var(--pe-muted)]">
                        Sandbox (Sudo / Maplerad ready)
                      </dd>
                    </div>
                  </dl>
                )}
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-[var(--pe-border)] pt-4">
                {selectedCard.status === "FROZEN" ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onUnfreeze(selectedCard.id)}
                    className="pe-press inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--pe-border-strong)] px-3.5 py-2 text-xs font-semibold hover:bg-[var(--pe-subtle)] disabled:opacity-50"
                  >
                    <LockKeyOpen size={14} weight="bold" />
                    <span>Reactivate card</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onRequestCancelWithMemo(selectedCard)}
                    className="pe-press inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--pe-accent)] px-3.5 py-2 text-xs font-semibold text-[var(--pe-accent-ink)] hover:opacity-90 disabled:opacity-50"
                  >
                    <LockKey size={14} weight="bold" />
                    <span>Cancel plan &amp; sweep to Yield</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onSimulateCharge(selectedCard)}
                  className="pe-press inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--pe-border-strong)] px-3.5 py-2 text-xs font-medium hover:bg-[var(--pe-subtle)] disabled:opacity-50"
                >
                  <Lightning size={14} weight="bold" />
                  <span>Test charge</span>
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onRequestDelete(selectedCard)}
                  className="pe-press ml-auto inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs text-[var(--pe-muted)] hover:bg-[var(--pe-subtle)] hover:text-[var(--pe-ink)] disabled:opacity-50"
                >
                  <Trash size={14} />
                  <span>Delete</span>
                </button>
              </div>
            </div>
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  );
}
