import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "@phosphor-icons/react/dist/ssr";
import { Navbar } from "@/components/Navbar";

export const metadata: Metadata = {
  title: "Page Not Found",
  description: "The page you requested could not be found on PayEven.",
};

export default function NotFound() {
  return (
    <div className="min-h-screen bg-[var(--pe-bg)] text-[var(--pe-ink)]">
      <Navbar />
      <main
        id="main-content"
        className="mx-auto flex min-h-[calc(100dvh-60px)] max-w-2xl flex-col items-start justify-center px-5 py-20 sm:px-8"
      >
        <p className="font-mono text-sm text-[var(--pe-muted)]">404</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-[-0.03em] sm:text-4xl">
          This page does not exist.
        </h1>
        <p className="mt-3 max-w-[44ch] text-sm leading-relaxed text-[var(--pe-muted)]">
          The link may have moved or been mistyped. Return to the PayEven home
          page or jump straight into your vault.
        </p>

        <div className="mt-8 flex flex-wrap items-center gap-3">
          <Link
            href="/"
            className="pe-press inline-flex items-center gap-2 rounded-lg bg-[var(--pe-invert-bg)] px-4 py-2.5 text-sm font-semibold text-[var(--pe-invert-ink)] hover:opacity-90"
          >
            <ArrowLeft size={15} weight="bold" />
            <span>Back to Home</span>
          </Link>
          <Link
            href="/dashboard"
            className="pe-press inline-flex items-center rounded-lg border border-[var(--pe-border-strong)] px-4 py-2.5 text-sm font-medium text-[var(--pe-ink)] hover:bg-[var(--pe-rail)]"
          >
            Open Vault
          </Link>
        </div>
      </main>
    </div>
  );
}
