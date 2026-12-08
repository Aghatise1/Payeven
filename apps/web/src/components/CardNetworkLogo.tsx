"use client";

export type CardNetwork = "verve" | "mastercard" | "visa" | "amex";

export interface CardColorTheme {
  id: string;
  name: string;
  swatch: string;
  background: string;
  specular: string;
  border: string;
  textColor: string;
  mutedColor: string;
  lightText: boolean;
}

/**
 * Physical card finishes inspired by the user's reference debit/metal cards:
 * Crimson Spark, Matte Pebbled Obsidian, Sky Ice, Brushed Champagne,
 * Deep Midnight, Burnt Orange, and Forest Matte.
 */
export const CARD_COLOR_THEMES: CardColorTheme[] = [
  {
    id: "crimson-spark",
    name: "Crimson Spark",
    swatch: "#B91C1C",
    background:
      "linear-gradient(125deg, #DC2626 0%, #991B1B 42%, #450A0A 82%, #1C0505 100%)",
    specular:
      "linear-gradient(108deg, transparent 14%, rgba(255, 196, 170, 0.28) 23%, transparent 33%)",
    border: "rgba(254, 202, 202, 0.28)",
    textColor: "#FFF5F5",
    mutedColor: "rgba(254, 226, 226, 0.78)",
    lightText: true,
  },
  {
    id: "matte-obsidian",
    name: "Matte Obsidian",
    swatch: "#18181B",
    background:
      "linear-gradient(135deg, #27272A 0%, #151518 52%, #09090B 100%)",
    specular:
      "linear-gradient(112deg, transparent 22%, rgba(255, 255, 255, 0.12) 32%, transparent 44%)",
    border: "rgba(255, 255, 255, 0.18)",
    textColor: "#FAFAFA",
    mutedColor: "rgba(244, 244, 245, 0.68)",
    lightText: true,
  },
  {
    id: "burnt-orange",
    name: "Burnt Orange",
    swatch: "#EA580C",
    background:
      "linear-gradient(135deg, #F97316 0%, #C2410C 48%, #431407 100%)",
    specular:
      "linear-gradient(108deg, transparent 16%, rgba(255, 237, 213, 0.25) 26%, transparent 38%)",
    border: "rgba(255, 237, 213, 0.26)",
    textColor: "#FFF7ED",
    mutedColor: "rgba(255, 237, 213, 0.78)",
    lightText: true,
  },
  {
    id: "sky-ice",
    name: "Sky Ice",
    swatch: "#60A5FA",
    background:
      "linear-gradient(135deg, #BAE6FD 0%, #7DD3FC 48%, #0284C7 100%)",
    specular:
      "linear-gradient(115deg, transparent 18%, rgba(255, 255, 255, 0.42) 30%, transparent 45%)",
    border: "rgba(255, 255, 255, 0.45)",
    textColor: "#0C192C",
    mutedColor: "rgba(12, 25, 44, 0.72)",
    lightText: false,
  },
  {
    id: "champagne-silver",
    name: "Champagne Silver",
    swatch: "#D6D3CB",
    background:
      "linear-gradient(135deg, #F5F4F0 0%, #DCD9CF 56%, #B8B4A8 100%)",
    specular:
      "linear-gradient(115deg, transparent 20%, rgba(255, 255, 255, 0.55) 32%, transparent 44%)",
    border: "rgba(17, 17, 19, 0.16)",
    textColor: "#141416",
    mutedColor: "rgba(20, 20, 22, 0.65)",
    lightText: false,
  },
  {
    id: "midnight-navy",
    name: "Midnight Brushed",
    swatch: "#1E3A5F",
    background:
      "linear-gradient(135deg, #1E3A5F 0%, #102038 56%, #070E1A 100%)",
    specular:
      "linear-gradient(110deg, transparent 18%, rgba(191, 219, 254, 0.18) 28%, transparent 40%)",
    border: "rgba(191, 219, 254, 0.24)",
    textColor: "#F0F7FF",
    mutedColor: "rgba(219, 234, 254, 0.74)",
    lightText: true,
  },
  {
    id: "forest-matte",
    name: "Forest Matte",
    swatch: "#15803D",
    background:
      "linear-gradient(135deg, #166534 0%, #0F3520 58%, #06180E 100%)",
    specular:
      "linear-gradient(110deg, transparent 18%, rgba(187, 247, 208, 0.16) 28%, transparent 40%)",
    border: "rgba(187, 247, 208, 0.22)",
    textColor: "#F0FDF4",
    mutedColor: "rgba(220, 252, 231, 0.74)",
    lightText: true,
  },
];

export function inferDefaultCardColor(
  linkedService: string,
  slotIndex: number
): string {
  const s = linkedService.toLowerCase();
  if (s.includes("adobe") || s.includes("airtel")) return "crimson-spark";
  if (s.includes("spotify")) return "forest-matte";
  if (s.includes("instagram")) return "burnt-orange";
  if (s.includes("salary") || s.includes("payroll")) return "matte-obsidian";
  if (s.includes("twitter") || s.includes("x")) return "midnight-navy";
  if (s.includes("tiktok")) return "sky-ice";
  return CARD_COLOR_THEMES[(slotIndex - 1) % CARD_COLOR_THEMES.length].id;
}

export function inferDefaultCardNetwork(
  linkedService: string,
  slotIndex: number
): CardNetwork {
  const s = linkedService.toLowerCase();
  if (s.includes("airtel") || s.includes("salary") || s.includes("jamb"))
    return "verve";
  if (s.includes("instagram")) return "mastercard";
  if (s.includes("adobe") || s.includes("spotify")) return "visa";
  if (s.includes("twitter") || s.includes("x")) return "amex";
  const order: CardNetwork[] = ["verve", "mastercard", "visa", "amex"];
  return order[(slotIndex - 1) % order.length];
}

export function getCardColorTheme(colorId: string): CardColorTheme {
  return (
    CARD_COLOR_THEMES.find((t) => t.id === colorId) || CARD_COLOR_THEMES[0]
  );
}

/** Realistic silver brushed EMV chip + optional contactless NFC wave icon */
export function RealisticCardChip({
  lightText = true,
  showContactless = true,
}: {
  lightText?: boolean;
  showContactless?: boolean;
}) {
  return (
    <span className="inline-flex items-center gap-2 select-none" aria-hidden="true">
      {showContactless && (
        <svg
          width="14"
          height="16"
          viewBox="0 0 16 18"
          fill="none"
          style={{ color: lightText ? "rgba(255,255,255,0.75)" : "rgba(17,17,19,0.68)" }}
        >
          <path d="M3 6.5a4 4 0 0 1 0 5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          <path d="M6.5 4.2a7.5 7.5 0 0 1 0 9.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          <path d="M10 2a11 11 0 0 1 0 14" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      )}
      <svg width="34" height="24" viewBox="0 0 38 28" fill="none">
        <defs>
          <linearGradient id="peChipMetal" x1="0" y1="0" x2="38" y2="28" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F4F4F5" />
            <stop offset="48%" stopColor="#C8C8CE" />
            <stop offset="100%" stopColor="#94949D" />
          </linearGradient>
        </defs>
        <rect x="0.5" y="0.5" width="37" height="27" rx="4.5" fill="url(#peChipMetal)" stroke="rgba(0,0,0,0.28)" />
        <path d="M12.5 1v26M25.5 1v26M1 9.5h11.5M25.5 9.5H37M1 18.5h11.5M25.5 18.5H37M12.5 14h13" stroke="rgba(24,24,27,0.42)" strokeWidth="0.9" />
      </svg>
    </span>
  );
}

export function CardNetworkLogo({
  network,
  lightText = true,
  className = "",
}: {
  network: CardNetwork;
  lightText?: boolean;
  className?: string;
}) {
  if (network === "verve") {
    return (
      <span
        className={`inline-flex items-center select-none ${className}`}
        aria-label="Verve"
      >
        <svg
          width="66"
          height="22"
          viewBox="0 0 112 36"
          fill="none"
          aria-hidden="true"
        >
          <circle cx="18" cy="18" r="16" fill="#E60000" />
          <path
            d="M8.8 10.5H13.8L18 22.4L22.2 10.5H27.2L20.4 26.8H15.6L8.8 10.5Z"
            fill="#FFFFFF"
          />
          <text
            x="33.5"
            y="26.2"
            fill={lightText ? "#FFFFFF" : "#0A4256"}
            fontSize="24"
            fontWeight="800"
            fontFamily="system-ui, -apple-system, sans-serif"
            letterSpacing="-0.8"
          >
            erve
          </text>
        </svg>
      </span>
    );
  }

  if (network === "mastercard") {
    return (
      <span
        className={`inline-flex flex-col items-center select-none ${className}`}
        aria-label="Mastercard"
      >
        <svg
          width="36"
          height="22"
          viewBox="0 0 36 22"
          fill="none"
          aria-hidden="true"
        >
          <circle cx="13" cy="11" r="9.5" fill="#EB001B" />
          <circle cx="23" cy="11" r="9.5" fill="#F79E1B" />
          <path
            d="M18 3.6A9.47 9.47 0 0 0 14.5 11c0 2.98 1.38 5.64 3.5 7.4A9.47 9.47 0 0 0 21.5 11c0-2.98-1.38-5.64-3.5-7.4Z"
            fill="#FF5F00"
          />
        </svg>
        <span
          className="-mt-0.5 text-[7.5px] font-semibold lowercase tracking-tight"
          style={{ color: lightText ? "rgba(255,255,255,0.92)" : "#141416" }}
        >
          mastercard
        </span>
      </span>
    );
  }

  if (network === "visa") {
    return (
      <span
        className={`inline-flex items-center select-none ${className}`}
        aria-label="Visa"
      >
        <span
          className="text-[16px] font-black italic tracking-[-0.04em]"
          style={{ color: lightText ? "#FFFFFF" : "#1E3A8A" }}
        >
          VISA
        </span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-extrabold tracking-[0.06em] select-none ${className}`}
      style={{
        borderColor: lightText
          ? "rgba(255,255,255,0.45)"
          : "rgba(17,17,19,0.45)",
        backgroundColor: "#006FCF",
        color: "#FFFFFF",
      }}
      aria-label="American Express"
    >
      AMEX
    </span>
  );
}
