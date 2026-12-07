import type { Metadata } from "next";
import { Geist, Geist_Mono, Outfit } from "next/font/google";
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

export const metadata: Metadata = {
  title: {
    default: "PayEven — Autonomous Cards, Bills & Stellar Yield",
    template: "%s | PayEven",
  },
  description:
    "Isolate subscriptions across up to 10 virtual cards, auto-cancel expiring free trials, automate bills, and sweep idle cash into 14.5% APY Stellar Yield.",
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
        </ThemeProvider>
      </body>
    </html>
  );
}
