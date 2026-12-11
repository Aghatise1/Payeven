import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Page Not Found",
  description: "The page you requested could not be found on PayEven.",
};

export default function NotFound() {
  return (
    <div className="min-h-screen bg-[var(--pe-bg)] text-[var(--pe-ink)]">
      <header className="flex h-15 items-center border-b border-[var(--pe-border)] px-5 sm:px-8">
        <a href="/" className="font-semibold tracking-tight">PayEven</a>
      </header>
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
          <a
            href="/"
            className="pe-press inline-flex items-center gap-2 rounded-lg bg-[var(--pe-invert-bg)] px-4 py-2.5 text-sm font-semibold text-[var(--pe-invert-ink)] hover:opacity-90"
          >
            <span aria-hidden="true">&#8592;</span>
            <span>Back to Home</span>
          </a>
          <a
            href="/dashboard"
            className="pe-press inline-flex items-center rounded-lg border border-[var(--pe-border-strong)] px-4 py-2.5 text-sm font-medium text-[var(--pe-ink)] hover:bg-[var(--pe-rail)]"
          >
            Open Vault
          </a>
        </div>
      </main>
    </div>
  );
}
