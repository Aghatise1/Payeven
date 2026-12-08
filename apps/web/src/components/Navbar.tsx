"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  List,
  MagnifyingGlass,
  Moon,
  Sun,
  X,
} from "@phosphor-icons/react";
import { SearchModal } from "./SiteUtilities";
import { useTheme } from "./ThemeProvider";

export function PayEvenMark() {
  return (
    <span
      aria-hidden="true"
      className="pe-wordmark flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[var(--pe-invert-bg)] text-[var(--pe-invert-ink)]"
    >
      <svg
        viewBox="0 0 256 256"
        width="18"
        height="18"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path fill="currentColor" d="M36 82a20 20 0 0 1 20-20h132l-40 40H56a20 20 0 0 1-20-20Zm184 92a20 20 0 0 1-20 20H68l40-40h92a20 20 0 0 1 20 20Z" />
      </svg>
    </span>
  );
}

export function Navbar() {
  const { theme, toggleTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  return (
    <>
      <header className="sticky top-0 z-40 h-15 border-b border-[var(--pe-border)] bg-[var(--pe-bg)]/92 backdrop-blur-md">
        <div className="mx-auto flex h-full max-w-6xl items-center justify-between gap-4 px-5 sm:px-8">
          <Link
            href="/"
            className="inline-flex items-center gap-2.5 text-[var(--pe-ink)] transition-opacity duration-150 hover:opacity-80"
          >
            <PayEvenMark />
            <span className="text-[15px] font-semibold tracking-tight">
              PayEven
            </span>
          </Link>

          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-7 text-sm text-[var(--pe-muted)] md:flex"
          >
            <a
              href="/#how-it-works"
              className="transition-colors duration-150 hover:text-[var(--pe-ink)]"
            >
              How it works
            </a>
            <a
              href="/#bills"
              className="transition-colors duration-150 hover:text-[var(--pe-ink)]"
            >
              Bills &amp; Yield
            </a>
            <a
              href="/#faq"
              className="transition-colors duration-150 hover:text-[var(--pe-ink)]"
            >
              FAQ
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search PayEven"
              className="pe-press inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-[var(--pe-border)] px-2.5 text-xs text-[var(--pe-muted)] hover:border-[var(--pe-border-strong)] hover:text-[var(--pe-ink)]"
            >
              <MagnifyingGlass size={15} />
              <span className="hidden sm:inline">Search</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={
                theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
              }
              className="pe-press flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-[var(--pe-border)] text-[var(--pe-ink)] hover:border-[var(--pe-border-strong)] hover:bg-[var(--pe-rail)]"
            >
              {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
            </button>

            <Link
              href="/dashboard"
              className="pe-press hidden shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-[var(--pe-accent)] px-4 py-2 text-xs font-semibold text-[var(--pe-accent-ink)] hover:opacity-90 sm:inline-flex"
            >
              <span>Open Vault</span>
              <ArrowRight size={14} weight="bold" />
            </Link>

            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-label={mobileOpen ? "Close menu" : "Open menu"}
              aria-expanded={mobileOpen}
              className="pe-press flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-[var(--pe-border)] text-[var(--pe-ink)] md:hidden"
            >
              {mobileOpen ? <X size={17} /> : <List size={17} />}
            </button>
          </div>
        </div>

        {/* Mobile dropdown menu */}
        {mobileOpen && (
          <div className="border-b border-[var(--pe-border)] bg-[var(--pe-bg)] px-5 py-4 md:hidden">
            <nav className="flex flex-col gap-3 text-sm">
              <a
                href="/#how-it-works"
                onClick={() => setMobileOpen(false)}
                className="py-1 text-[var(--pe-ink)]"
              >
                How it works
              </a>
              <a
                href="/#bills"
                onClick={() => setMobileOpen(false)}
                className="py-1 text-[var(--pe-ink)]"
              >
                Bills &amp; Yield
              </a>
              <a
                href="/#faq"
                onClick={() => setMobileOpen(false)}
                className="py-1 text-[var(--pe-ink)]"
              >
                FAQ
              </a>
              <Link
                href="/dashboard"
                onClick={() => setMobileOpen(false)}
                className="pe-press mt-2 inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--pe-invert-bg)] px-4 py-2.5 text-sm font-semibold text-[var(--pe-invert-ink)]"
              >
                <span>Open Vault</span>
                <ArrowRight size={15} weight="bold" />
              </Link>
            </nav>
          </div>
        )}
      </header>

      <SearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
    </>
  );
}
