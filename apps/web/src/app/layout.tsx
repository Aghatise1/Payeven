import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Outfit } from "next/font/google";
import { PwaInstallPrompt } from "@/components/PwaInstallPrompt";
import { CookieBanner, FloatingUtilities } from "@/components/SiteUtilities";
import { ThemeProvider } from "@/components/ThemeProvider";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

const outfitFont = Outfit({
  variable: "--font-outfit",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://payeven.app").replace(/\/+$/, "");

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "PayEven — Autonomous Virtual Debit Cards, Bills & Multi-Chain Vault",
    template: "%s | PayEven",
  },
  description:
    "PayEven isolates subscriptions across prepaid virtual debit cards, auto-cancels expiring free trials, automates utility bills, and tracks live CoinGecko crypto prices across 7 blockchains with Bob AI.",
  keywords: [
    "PayEven",
    "virtual debit cards",
    "subscription manager",
    "Bob AI financial assistant",
    "Stellar Soroban",
    "Solana wallet",
    "CoinGecko crypto prices",
    "Nigerian bill payments",
  ],
  authors: [{ name: "Aghatise · PayEven Engineering", url: SITE_URL }],
  creator: "Aghatise · PayEven Engineering",
  publisher: "PayEven",
  alternates: {
    canonical: "/",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-snippet": -1,
      "max-image-preview": "large",
      "max-video-preview": -1,
    },
  },
  openGraph: {
    type: "website",
    url: SITE_URL,
    siteName: "PayEven",
    title: "PayEven — Autonomous Virtual Debit Cards, Bills & Multi-Chain Vault",
    description:
      "Isolate subscriptions on prepaid virtual debit cards, automate bills and utilities, and manage 7-chain Testnet wallets with Bob AI and live CoinGecko pricing.",
  },
  twitter: {
    card: "summary_large_image",
    title: "PayEven — Autonomous Virtual Debit Cards, Bills & Multi-Chain Vault",
    description:
      "Prepaid virtual debit cards, trial shield, automated bills, and 7-chain Testnet wallets powered by Bob AI.",
  },
  other: {
    "article:published_time": "2026-12-08T00:00:00Z",
    "article:modified_time": "2026-12-08T18:00:00Z",
    "article:author": "Aghatise · PayEven Engineering",
  },
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "PayEven",
  },
};

export const viewport: Viewport = {
  themeColor: "#09090b",
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${outfitFont.variable}`}
      suppressHydrationWarning
    >
      <body className="min-h-screen bg-[var(--pe-bg)] font-sans text-[var(--pe-ink)] antialiased">
        <ThemeProvider>
          <a
            href="#main-content"
            className="sr-only fixed top-3 left-3 z-[60] rounded-lg bg-[var(--pe-invert-bg)] px-4 py-2 text-xs font-semibold text-[var(--pe-invert-ink)] focus:not-sr-only"
          >
            Skip to content
          </a>
          <div id="scroll-sentinel" aria-hidden="true" className="h-px w-full" />
          {children}
          <CookieBanner />
          <FloatingUtilities />
          <PwaInstallPrompt />
        </ThemeProvider>
      </body>
    </html>
  );
}
