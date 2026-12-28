import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { RouteUtilities } from "@/components/RouteUtilities";
import { ThemeProvider } from "@/components/ThemeProvider";
import "./globals.css";

const geistSans = localFont({
  src: "../../public/fonts/geist-latin-variable.woff2",
  weight: "100 900",
  variable: "--font-geist-sans",
  preload: false,
});

const geistMono = localFont({
  src: "../../public/fonts/geistmono-latin-variable.woff2",
  weight: "100 900",
  variable: "--font-geist-mono",
  preload: false,
});

const outfitFont = localFont({
  src: "../../public/fonts/outfit-latin-variable.woff2",
  weight: "100 900",
  variable: "--font-outfit",
  preload: false,
});

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://payeven.app").replace(/\/+$/, "");

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "PayEven | Crew payouts on Stellar Testnet",
    template: "%s | PayEven",
  },
  description: "Track a client invoice, split the shoot budget with Bob and review each crew payment before signing in Freighter.",
  keywords: ["PayEven", "Stellar Testnet", "crew payouts", "project budgets", "Freighter", "XLM"],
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
    title: "PayEven | Crew payouts on Stellar Testnet",
    description: "Track a client invoice, split the shoot budget with Bob and review each crew payment before signing in Freighter.",
  },
  twitter: {
    card: "summary_large_image",
    title: "PayEven | Crew payouts on Stellar Testnet",
    description: "Track a client invoice, split the shoot budget with Bob and review each crew payment before signing in Freighter.",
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
      {/* Grammarly injects data-gr-* attributes on body before hydration. */}
      <body suppressHydrationWarning className="min-h-screen bg-[var(--pe-bg)] font-sans text-[var(--pe-ink)] antialiased">
        <ThemeProvider>
          <a
            href="#main-content"
            style={{ fontFamily: "system-ui, sans-serif" }}
            className="sr-only fixed top-3 left-3 z-[60] rounded-lg bg-[var(--pe-invert-bg)] px-4 py-2 text-xs font-semibold text-[var(--pe-invert-ink)] focus:not-sr-only"
          >
            Skip to content
          </a>
          <div id="scroll-sentinel" aria-hidden="true" className="h-px w-full" />
          {children}
          <RouteUtilities />
        </ThemeProvider>
      </body>
    </html>
  );
}
