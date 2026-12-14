"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  CaretLeft,
  CaretRight,
  Check,
  Clock,
  Copy,
  Eye,
  EyeSlash,
  Lightning,
  LockKey,
  LockKeyOpen,
  Plus,
  Storefront,
  Trash,
  X,
} from "@phosphor-icons/react";
import {
  formatNgn,
  MAX_SUB_CARDS,
  type LedgerTransaction,
  type VirtualSubCard,
} from "@payfair/shared";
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
  transactions?: LedgerTransaction[];
  ownerName: string;
  busy: boolean;
  cardStyles: Record<string, CardStylePreference>;
  onUpdateCardStyle: (cardId: string, next: Partial<CardStylePreference>) => void;
  onUpdateMerchants?: (cardId: string, allowedMerchants: string[]) => Promise<void>;
  onRequestCancelWithMemo: (card: VirtualSubCard) => void;
  onUnfreeze: (cardId: string) => void;
  onSimulateCharge: (card: VirtualSubCard) => void;
  onRequestDelete: (card: VirtualSubCard) => void;
  onOpenNewCard?: () => void;
}

const NETWORKS: Array<{ id: CardNetwork; label: string }> = [
  { id: "verve", label: "Verve" },
  { id: "mastercard", label: "Mastercard" },
  { id: "visa", label: "Visa" },
  { id: "amex", label: "Amex" },
];

function formatShortDate(isoDate: string): string {
  const d = new Date(isoDate.includes("T") ? isoDate : `${isoDate}T00:00:00`);
  return Number.isNaN(d.getTime())
    ? isoDate
    : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function CardFlowerDeck({
  cards,
  transactions = [],
  ownerName,
  busy,
  cardStyles,
  onUpdateCardStyle,
  onUpdateMerchants,
  onRequestCancelWithMemo,
  onUnfreeze,
  onSimulateCharge,
  onRequestDelete,
  onOpenNewCard,
}: CardFlowerDeckProps) {
  const reduceMotion = useReducedMotion();
  const [selectedId, setSelectedId] = useState<string>(cards[0]?.id || "");
  const [detailTab, setDetailTab] = useState<"controls" | "merchants" | "activity">("controls");
  const [revealSensitive, setRevealSensitive] = useState(false);
  const [copiedPan, setCopiedPan] = useState(false);
  const [newMerchant, setNewMerchant] = useState("");
  const [merchantError, setMerchantError] = useState<string | null>(null);

  const galleryRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const dragOrigin = useRef<{ x: number; y: number; dragged: boolean }>({
    x: 0,
    y: 0,
    dragged: false,
  });

  // Keep selectedId valid if cards change
  useEffect(() => {
    if (cards.length > 0 && !cards.some((c) => c.id === selectedId)) {
      setSelectedId(cards[0].id);
      setRevealSensitive(false);
    }
  }, [cards, selectedId]);

  const selectedIndex = Math.max(
    0,
    cards.findIndex((c) => c.id === selectedId)
  );
  const selectedCard = cards[selectedIndex] || cards[0] || null;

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

  function selectCardByIndex(idx: number, focus = false) {
    if (cards.length === 0) return;
    const bounded = Math.max(0, Math.min(cards.length - 1, idx));
    const target = cards[bounded];
    setSelectedId(target.id);
    setRevealSensitive(false);
    setMerchantError(null);
    const el = cardRefs.current[target.id];
    if (el) {
      if (focus) el.focus({ preventScroll: true });
      el.scrollIntoView({
        behavior: reduceMotion ? "auto" : "smooth",
        block: "nearest",
        inline: "center",
      });
    }
  }

  function handleGalleryKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      selectCardByIndex(selectedIndex + 1, true);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      selectCardByIndex(selectedIndex - 1, true);
    } else if (e.key === "Home") {
      e.preventDefault();
      selectCardByIndex(0, true);
    } else if (e.key === "End") {
      e.preventDefault();
      selectCardByIndex(cards.length - 1, true);
    }
  }

  function handleCopyPan(pan: string) {
    navigator.clipboard?.writeText(pan.replace(/\s+/g, ""));
    setCopiedPan(true);
    window.setTimeout(() => setCopiedPan(false), 1400);
  }

  const cardActivity = useMemo(() => {
    if (!selectedCard) return [];
    const last4 = selectedCard.last4;
    const labelLower = selectedCard.label.toLowerCase();
    const serviceLower = selectedCard.linkedService.toLowerCase();
    return transactions
      .filter((tx) => {
        const metaCardId =
          typeof tx.metadata?.cardId === "string" ? tx.metadata.cardId : "";
        const titleLower = tx.title.toLowerCase();
        return (
          metaCardId === selectedCard.id ||
          titleLower.includes(last4) ||
          titleLower.includes(labelLower) ||
          titleLower.includes(serviceLower)
        );
      })
      .slice(0, 6);
  }, [selectedCard, transactions]);

  async function handleAddMerchant(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCard || !onUpdateMerchants) return;
    const trimmed = newMerchant.trim();
    if (trimmed.length < 2) {
      setMerchantError("Enter a merchant or service name (at least 2 characters).");
      return;
    }
    const current = selectedCard.allowedMerchants || [selectedCard.linkedService];
    if (current.some((m) => m.toLowerCase() === trimmed.toLowerCase())) {
      setMerchantError(`"${trimmed}" is already assigned to this card.`);
      return;
    }
    setMerchantError(null);
    await onUpdateMerchants(selectedCard.id, [...current, trimmed]);
    setNewMerchant("");
  }

  async function handleRemoveMerchant(merchant: string) {
    if (!selectedCard || !onUpdateMerchants) return;
    const current = selectedCard.allowedMerchants || [selectedCard.linkedService];
    if (current.length <= 1) {
      setMerchantError("Keep at least one approved merchant on this card.");
      return;
    }
    setMerchantError(null);
    await onUpdateMerchants(
      selectedCard.id,
      current.filter((m) => m !== merchant)
    );
  }

  if (cards.length === 0) {
    return (
      <div className="pe-glass-panel rounded-2xl p-10 text-center sm:p-12">
        <p className="text-sm font-semibold text-[var(--pe-ink)]">
          No virtual debit cards yet
        </p>
        <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-[var(--pe-muted)]">
          Isolate each subscription on its own prepaid virtual card with a monthly spend cap and trial protection.
        </p>
        {onOpenNewCard && (
          <button
            type="button"
            onClick={onOpenNewCard}
            className="pe-press mt-5 inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl bg-[var(--pe-accent)] px-4 py-2.5 text-xs font-semibold text-[var(--pe-accent-ink)] hover:opacity-90"
          >
            <Plus size={14} weight="bold" />
            <span>Create your first card</span>
          </button>
        )}
      </div>
    );
  }

  const activeStyle = selectedCard ? resolveStyle(selectedCard) : null;
  const activeTheme = activeStyle
    ? getCardColorTheme(activeStyle.colorId)
    : CARD_COLOR_THEMES[0];
  const assignedMerchants =
    selectedCard?.allowedMerchants && selectedCard.allowedMerchants.length > 0
      ? selectedCard.allowedMerchants
      : selectedCard
        ? [selectedCard.linkedService]
        : [];
  const isFrozen = selectedCard?.status === "FROZEN";

  return (
    <div className="space-y-5">
      {/* Gallery Header + Explicit Prev/Next Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-[var(--pe-ink)]">
            Virtual Prepaid Debit Cards
          </h2>
          <p className="mt-0.5 text-xs text-[var(--pe-muted)]">
            {cards.length} of {MAX_SUB_CARDS} cards active · Select a card by tap, click, or arrow keys
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="font-mono text-xs text-[var(--pe-muted)] tabular-nums">
            {selectedIndex + 1} / {cards.length}
          </span>
          <button
            type="button"
            onClick={() => selectCardByIndex(selectedIndex - 1)}
            disabled={selectedIndex === 0}
            aria-label="Previous card"
            className="pe-press flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-card)] text-[var(--pe-ink)] disabled:cursor-not-allowed disabled:opacity-35"
          >
            <CaretLeft size={16} weight="bold" />
          </button>
          <button
            type="button"
            onClick={() => selectCardByIndex(selectedIndex + 1)}
            disabled={selectedIndex === cards.length - 1}
            aria-label="Next card"
            className="pe-press flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-card)] text-[var(--pe-ink)] disabled:cursor-not-allowed disabled:opacity-35"
          >
            <CaretRight size={16} weight="bold" />
          </button>
        </div>
      </div>

      {/* STRAIGHT, FACE-ON SCROLLABLE / SWIPEABLE GALLERY (Zero overlap, zero clipping, drag-safe) */}
      <div
        role="group"
        aria-label="Virtual prepaid debit cards"
        onKeyDown={handleGalleryKeyDown}
        className="pe-glass-panel rounded-2xl p-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pe-accent)] sm:p-5"
      >
        <div
          ref={galleryRef}
          className="flex snap-x snap-mandatory gap-4 overflow-x-auto px-1 pt-3 pb-4"
          style={{
            touchAction: "pan-x pan-y",
            WebkitOverflowScrolling: "touch",
          }}
        >
          {cards.map((card, index) => {
            const stylePref = resolveStyle(card);
            const theme = getCardColorTheme(stylePref.colorId);
            const isSelected = selectedCard?.id === card.id;
            const cardFrozen = card.status === "FROZEN";
            const merchants =
              card.allowedMerchants && card.allowedMerchants.length > 0
                ? card.allowedMerchants
                : [card.linkedService];

            return (
              <motion.button
                key={card.id}
                ref={(el) => {
                  cardRefs.current[card.id] = el;
                }}
                type="button"
                tabIndex={isSelected ? 0 : -1}
                aria-pressed={isSelected}
                onPointerDown={(e) => {
                  dragOrigin.current = {
                    x: e.clientX,
                    y: e.clientY,
                    dragged: false,
                  };
                }}
                onPointerMove={(e) => {
                  if (
                    Math.hypot(
                      e.clientX - dragOrigin.current.x,
                      e.clientY - dragOrigin.current.y
                    ) > 8
                  ) {
                    dragOrigin.current.dragged = true;
                  }
                }}
                onClick={(event) => {
                  if (event.detail && dragOrigin.current.dragged) {
                    dragOrigin.current.dragged = false;
                    return;
                  }
                  selectCardByIndex(index);
                }}
                animate={
                  reduceMotion
                    ? undefined
                    : {
                        y: isSelected ? -6 : 0,
                        scale: isSelected ? 1.02 : 0.99,
                      }
                }
                transition={
                  reduceMotion
                    ? { duration: 0 }
                    : { type: "spring", duration: 0.34, bounce: 0 }
                }
                style={{
                  backgroundImage: `${theme.specular}, ${theme.background}`,
                  borderColor: isSelected
                    ? "var(--pe-accent-bright)"
                    : theme.border,
                  color: theme.textColor,
                  boxShadow: isSelected
                    ? "0 18px 34px rgba(0,0,0,0.34), 0 0 0 1px rgba(255,255,255,0.28)"
                    : "0 8px 20px rgba(0,0,0,0.18)",
                }}
                className="relative flex h-[184px] w-[292px] shrink-0 snap-center cursor-pointer flex-col justify-between overflow-hidden rounded-2xl border p-4 text-left select-none sm:w-[304px]"
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 opacity-25"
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
                      {merchants.slice(0, 2).join(" · ")}
                      {merchants.length > 2 ? ` +${merchants.length - 2}` : ""}
                    </p>
                    <p className="mt-0.5 truncate text-sm font-semibold tracking-tight">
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

                <div className="relative z-10 flex items-end justify-between gap-2">
                  <div>
                    <p
                      className="text-[10px]"
                      style={{ color: theme.mutedColor }}
                    >
                      Prepaid balance
                    </p>
                    <p className="font-mono text-sm font-semibold tabular-nums">
                      {formatNgn(card.allocatedBalanceNgn)}
                    </p>
                  </div>
                  <span
                    className="rounded-full px-2.5 py-0.5 text-[10px] font-semibold"
                    style={{
                      backgroundColor: cardFrozen
                        ? "rgba(0,0,0,0.52)"
                        : "rgba(0,0,0,0.28)",
                      color: "#FFFFFF",
                    }}
                  >
                    {cardFrozen
                      ? "Frozen"
                      : card.isFreeTrial
                        ? `Trial · ${card.trialDaysRemaining ?? 1}d`
                        : card.status === "AT_RISK"
                          ? `${card.activity.daysInactive}d idle`
                          : "Active"}
                  </span>
                </div>
              </motion.button>
            );
          })}
        </div>

        {/* Accessible Quick-Select Strip (usable without motion or dragging) */}
        <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-[var(--pe-border)] pt-3">
          {cards.map((card, index) => {
            const active = selectedCard?.id === card.id;
            return (
              <button
                key={`pill-${card.id}`}
                aria-pressed={active}
                type="button"
                onClick={() => selectCardByIndex(index)}
                className={`pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? "border-[var(--pe-invert-bg)] bg-[var(--pe-invert-bg)] text-[var(--pe-invert-ink)]"
                    : "border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] text-[var(--pe-ink)] opacity-80 hover:opacity-100"
                }`}
              >
                <span className="truncate max-w-[140px]">{card.label}</span>
                <span className="font-mono text-[10px] opacity-70">
                  {card.last4}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* STABLE SELECTED CARD DETAILS PANEL STRICTLY BELOW GALLERY (Fixed structure, zero layout jump) */}
      {selectedCard && activeStyle && (
        <section
          aria-label="Selected card details"
          className="pe-glass-panel min-h-[340px] rounded-2xl p-5 sm:p-6"
        >
          {/* Top Summary Bar */}
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--pe-border)] pb-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-lg font-semibold tracking-tight text-[var(--pe-ink)]">
                  {selectedCard.label}
                </h3>
                <span className="rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-2 py-0.5 font-mono text-[11px] text-[var(--pe-muted)]">
                  Prepaid Debit · {activeStyle.network.toUpperCase()}
                </span>
              </div>
              <p className="mt-1 font-mono text-xs text-[var(--pe-muted)] tabular-nums">
                {revealSensitive
                  ? selectedCard.fullPseudoPan
                  : selectedCard.maskedPan}{" "}
                · Exp {selectedCard.expiry} · CVV{" "}
                {revealSensitive ? selectedCard.cvv : "•••"} · Holder:{" "}
                {ownerName}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setRevealSensitive((v) => !v)}
                className="pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--pe-ink)]"
              >
                {revealSensitive ? <EyeSlash size={14} /> : <Eye size={14} />}
                <span>{revealSensitive ? "Mask number" : "Reveal details"}</span>
              </button>
              <button
                type="button"
                onClick={() => handleCopyPan(selectedCard.fullPseudoPan)}
                className="pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--pe-ink)]"
              >
                {copiedPan ? <Check size={14} /> : <Copy size={14} />}
                <span>{copiedPan ? "Copied" : "Copy PAN"}</span>
              </button>
            </div>
          </div>

          {/* Stable Metrics Row */}
          <div className="grid grid-cols-2 gap-4 border-b border-[var(--pe-border)] py-4 sm:grid-cols-4">
            <div>
              <p className="text-[11px] text-[var(--pe-muted)]">Card balance</p>
              <p className="mt-1 font-mono text-lg font-semibold text-[var(--pe-ink)] tabular-nums">
                {formatNgn(selectedCard.allocatedBalanceNgn)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[var(--pe-muted)]">Monthly limit</p>
              <p className="mt-1 font-mono text-lg font-semibold text-[var(--pe-ink)] tabular-nums">
                {formatNgn(selectedCard.monthlyBudgetNgn)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[var(--pe-muted)]">Next billing</p>
              <p className="mt-1 font-mono text-sm font-semibold text-[var(--pe-ink)]">
                {formatShortDate(selectedCard.nextBillingDate)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[var(--pe-muted)]">Card status</p>
              <p className="mt-1 text-sm font-semibold text-[var(--pe-ink)]">
                {isFrozen
                  ? "Frozen"
                  : selectedCard.isFreeTrial
                    ? `Trial (${selectedCard.trialDaysRemaining ?? 1}d left)`
                    : selectedCard.activity.daysInactive >=
                        selectedCard.inactivityThresholdDays
                      ? `Idle (${selectedCard.activity.daysInactive}d)`
                      : "Active"}
              </p>
            </div>
          </div>

          {/* Sub-Tabs inside Stable Panel: Controls / Assigned Merchants / Recent Activity */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="Card detail sections"
              className="inline-flex items-center gap-1 rounded-xl border border-[var(--pe-border)] bg-[var(--pe-subtle)] p-1 text-xs"
            >
              {(
                [
                  { id: "controls", label: "Controls & Finish" },
                  {
                    id: "merchants",
                    label: `Merchants (${assignedMerchants.length})`,
                  },
                  { id: "activity", label: `Activity (${cardActivity.length})` },
                ] as const
              ).map((t) => {
                const active = detailTab === t.id;
                return (
                  <button
                    key={t.id}
                    role="tab"
                    type="button"
                    aria-selected={active}
                    onClick={() => setDetailTab(t.id)}
                    className={`cursor-pointer rounded-lg px-3 py-1.5 font-medium transition-colors ${
                      active
                        ? "bg-[var(--pe-invert-bg)] text-[var(--pe-invert-ink)]"
                        : "text-[var(--pe-muted)] hover:text-[var(--pe-ink)]"
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>

            {/* Primary Card Actions */}
            <div className="flex flex-wrap items-center gap-2">
              {isFrozen ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onUnfreeze(selectedCard.id)}
                  className="pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[var(--pe-invert-bg)] px-3.5 py-2 text-xs font-semibold text-[var(--pe-invert-ink)] disabled:opacity-50"
                >
                  <LockKeyOpen size={14} weight="bold" />
                  <span>Unfreeze card</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onRequestCancelWithMemo(selectedCard)}
                    className="pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[var(--pe-invert-bg)] px-3.5 py-2 text-xs font-semibold text-[var(--pe-invert-ink)] disabled:opacity-50"
                  >
                    <LockKey size={14} weight="bold" />
                    <span>Pause &amp; sweep</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onSimulateCharge(selectedCard)}
                    className="pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 py-2 text-xs font-medium text-[var(--pe-ink)] disabled:opacity-50"
                  >
                    <Lightning size={14} />
                    <span>Test charge</span>
                  </button>
                </>
              )}

              <button
                type="button"
                disabled={busy}
                onClick={() => onRequestDelete(selectedCard)}
                className="pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--pe-border-strong)] px-3 py-2 text-xs font-medium text-[var(--pe-muted)] hover:text-[var(--pe-ink)] disabled:opacity-50"
              >
                <Trash size={14} />
                <span>Delete</span>
              </button>
            </div>
          </div>

          {/* Tab Panel Content (Steady height container) */}
          <div className="mt-5 min-h-[136px]">
            {detailTab === "controls" && (
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                <div>
                  <p className="text-xs font-medium text-[var(--pe-muted)]">
                    Card finish
                  </p>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    {CARD_COLOR_THEMES.map((themeOption) => {
                      const active = activeStyle.colorId === themeOption.id;
                      return (
                        <button
                          key={themeOption.id}
                          type="button"
                          title={themeOption.name}
                          onClick={() =>
                            onUpdateCardStyle(selectedCard.id, {
                              colorId: themeOption.id,
                            })
                          }
                          className={`pe-press flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border-2 ${
                            active
                              ? "border-[var(--pe-ink)]"
                              : "border-transparent"
                          }`}
                          style={{ backgroundColor: themeOption.swatch }}
                        >
                          {active && (
                            <Check
                              size={13}
                              weight="bold"
                              color={themeOption.lightText ? "#fff" : "#111"}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <p className="text-xs font-medium text-[var(--pe-muted)]">
                    Card rail network
                  </p>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    {NETWORKS.map((net) => {
                      const active = activeStyle.network === net.id;
                      return (
                        <button
                          key={net.id}
                          type="button"
                          onClick={() =>
                            onUpdateCardStyle(selectedCard.id, {
                              network: net.id,
                            })
                          }
                          className={`pe-press cursor-pointer rounded-xl border px-3 py-1.5 text-xs font-medium ${
                            active
                              ? "border-[var(--pe-invert-bg)] bg-[var(--pe-invert-bg)] text-[var(--pe-invert-ink)]"
                              : "border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] text-[var(--pe-ink)]"
                          }`}
                        >
                          {net.label}
                        </button>
                      );
                    })}
                  </div>
                  <p className="mt-3 text-[11px] text-[var(--pe-muted)]">
                    Sandbox issuance active · Idle threshold:{" "}
                    <strong className="text-[var(--pe-ink)]">
                      {selectedCard.inactivityThresholdDays} days
                    </strong>
                    {selectedCard.cancellationMemo && (
                      <> · Memo: &ldquo;{selectedCard.cancellationMemo}&rdquo;</>
                    )}
                  </p>
                </div>
              </div>
            )}

            {detailTab === "merchants" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  {assignedMerchants.map((merchant) => (
                    <span
                      key={merchant}
                      className="inline-flex items-center gap-2 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--pe-ink)]"
                    >
                      <Storefront size={13} className="text-[var(--pe-muted)]" />
                      <span>{merchant}</span>
                      {onUpdateMerchants && assignedMerchants.length > 1 && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleRemoveMerchant(merchant)}
                          aria-label={`Remove ${merchant}`}
                          className="cursor-pointer rounded p-0.5 text-[var(--pe-muted)] hover:text-[var(--pe-ink)]"
                        >
                          <X size={11} weight="bold" />
                        </button>
                      )}
                    </span>
                  ))}
                </div>

                {onUpdateMerchants && (
                  <form
                    onSubmit={(e) => void handleAddMerchant(e)}
                    className="flex flex-wrap items-center gap-2"
                  >
                    <input
                      type="text"
                      value={newMerchant}
                      onChange={(e) => setNewMerchant(e.target.value)}
                      placeholder="Add merchant or service (e.g. Netflix, CapCut, Chowdeck)"
                      className="min-w-[220px] flex-1 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-subtle)] px-3 py-2 text-xs text-[var(--pe-ink)] placeholder:text-[var(--pe-muted)] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={busy || newMerchant.trim().length < 2}
                      className="pe-press inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[var(--pe-invert-bg)] px-3.5 py-2 text-xs font-semibold text-[var(--pe-invert-ink)] disabled:opacity-40"
                    >
                      <Plus size={13} weight="bold" />
                      <span>Assign merchant</span>
                    </button>
                  </form>
                )}

                {merchantError && (
                  <p role="alert" className="text-xs text-[var(--pe-ink)]">
                    {merchantError}
                  </p>
                )}

                <p className="text-[11px] leading-relaxed text-[var(--pe-muted)]">
                  A single prepaid card can cover multiple approved services in the same budget category. Sandbox issuance validates merchant allowlists locally; live enforcement depends on issuer merchant-ID and MCC rules.
                </p>
              </div>
            )}

            {detailTab === "activity" && (
              <div>
                {cardActivity.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[var(--pe-muted)]">
                    No recorded card events yet. Use &ldquo;Test charge&rdquo; or pause this card to see real ledger activity here.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--pe-border)]">
                    {cardActivity.map((tx) => (
                      <div
                        key={tx.id}
                        className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="font-medium text-[var(--pe-ink)]">
                            {tx.title}
                          </p>
                          <p className="mt-0.5 inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--pe-muted)]">
                            <Clock size={11} />
                            <span>
                              {new Date(tx.createdAt).toLocaleString()} ·{" "}
                              {tx.status.toLowerCase()}
                            </span>
                          </p>
                        </div>
                        <span className="font-mono font-semibold text-[var(--pe-ink)] tabular-nums">
                          {tx.amountNgn > 0 ? formatNgn(tx.amountNgn) : "Policy"}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
