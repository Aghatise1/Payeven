"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowUp,
  ChatCircle,
  Check,
  EnvelopeSimple,
  MagnifyingGlass,
  Phone,
  X,
} from "@phosphor-icons/react";
import { motion, useScroll, useSpring } from "motion/react";

export interface SearchItem {
  id: string;
  title: string;
  subtitle: string;
  category: string;
  href?: string;
  onSelect?: () => void;
}

const DEFAULT_SITE_ITEMS: SearchItem[] = [
  {
    id: "home",
    title: "Home",
    subtitle: "PayEven overview and interactive card preview",
    category: "Page",
    href: "/",
  },
  {
    id: "dashboard",
    title: "Dashboard",
    subtitle: "Money made, money saved, yield chart, and app activity",
    category: "App",
    href: "/dashboard?tab=dashboard",
  },
  {
    id: "cards",
    title: "Cards",
    subtitle: "Flower card deck for up to 10 Verve, Visa, Mastercard, and Amex cards",
    category: "App",
    href: "/dashboard?tab=cards",
  },
  {
    id: "alerts",
    title: "Alerts",
    subtitle: "Pending freeze and sweep approvals",
    category: "App",
    href: "/dashboard?tab=alerts",
  },
  {
    id: "bills",
    title: "Bills",
    subtitle: "Recurring utility bills, monthly payroll, and group batches",
    category: "App",
    href: "/dashboard?tab=bills",
  },
  {
    id: "yield",
    title: "Yield",
    subtitle: "Multi-Chain Yield earnings and verified transaction history",
    category: "App",
    href: "/dashboard?tab=yield",
  },
  {
    id: "settings",
    title: "Settings",
    subtitle: "Stellar wallet, Standard plan, Turbo Mode agreement, and Kill Switch",
    category: "App",
    href: "/dashboard?tab=settings",
  },
  {
    id: "faq",
    title: "Frequently Asked Questions",
    subtitle: "How virtual cards, Multi-Chain Yield, and Ask-First safety work",
    category: "Section",
    href: "/#faq",
  },
];

export function ScrollProgressBar() {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 240,
    damping: 32,
    restDelta: 0.001,
  });

  return (
    <motion.div
      aria-hidden="true"
      className="no-print fixed top-0 right-0 left-0 z-50 h-[2px] origin-left bg-[var(--pe-accent)]"
      style={{ scaleX }}
    />
  );
}

export function SearchModal({
  open,
  onClose,
  extraItems = [],
}: {
  open: boolean;
  onClose: () => void;
  extraItems?: SearchItem[];
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (open) onClose();
      } else if (e.key === "Escape" && open) {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const results = useMemo(() => {
    const all = [...extraItems, ...DEFAULT_SITE_ITEMS];
    const q = query.trim().toLowerCase();
    if (!q) return all.slice(0, 8);
    return all.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
    );
  }, [extraItems, query]);

  if (!open) return null;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-4 pt-20 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search PayEven"
        className="pe-modal w-full max-w-lg overflow-hidden rounded-2xl border border-[var(--pe-border-strong)] bg-[var(--pe-card)] text-[var(--pe-ink)]"
      >
        <div className="flex items-center gap-3 border-b border-[var(--pe-border)] px-4 py-3">
          <MagnifyingGlass size={17} className="shrink-0 text-[var(--pe-muted)]" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search pages, cards, bills, and yield"
            placeholder="Search cards, bills, yield, FAQ..."
            className="w-full bg-transparent text-sm text-[var(--pe-ink)] outline-none placeholder:text-[var(--pe-muted)]"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="cursor-pointer rounded p-1 text-[var(--pe-muted)] hover:text-[var(--pe-ink)]"
          >
            <X size={15} />
          </button>
        </div>

        <div className="max-h-80 divide-y divide-[var(--pe-border)] overflow-y-auto">
          {results.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs text-[var(--pe-muted)]">
              No results matching &ldquo;{query}&rdquo;.
            </p>
          ) : (
            results.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.onSelect) {
                    item.onSelect();
                  } else if (item.href) {
                    router.push(item.href);
                  }
                  setQuery("");
                  onClose();
                }}
                className="flex w-full cursor-pointer items-center justify-between gap-4 px-4 py-3 text-left transition-colors duration-150 hover:bg-[var(--pe-rail)]"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[var(--pe-ink)]">
                    {item.title}
                  </p>
                  <p className="truncate text-xs text-[var(--pe-muted)]">
                    {item.subtitle}
                  </p>
                </div>
                <span className="shrink-0 font-mono text-[11px] text-[var(--pe-muted)]">
                  {item.category}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export function CookieBanner() {
  const pathname = usePathname();
  const [visible, setVisible] = useState(false);

  const isImmersive =
    pathname === "/" || pathname === "/login" || pathname === "/signup";

  useEffect(() => {
    if (isImmersive) return;
    try {
      const choice = window.localStorage.getItem("payeven_cookies");
      if (!choice) setVisible(true);
    } catch {
      // Ignore
    }
  }, [isImmersive]);

  function decide(val: "all" | "essential") {
    try {
      window.localStorage.setItem("payeven_cookies", val);
    } catch {
      // Ignore
    }
    setVisible(false);
  }

  if (isImmersive || !visible) return null;

  return (
    <div
      role="region"
      aria-label="Cookie notice"
      className="no-print pe-toast fixed right-4 bottom-4 left-4 z-40 mx-auto flex max-w-xl flex-col items-start justify-between gap-3 rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-card)] px-4 py-3 text-xs text-[var(--pe-ink)] sm:flex-row sm:items-center"
    >
      <p className="leading-relaxed text-[var(--pe-muted)]">
        PayEven uses essential local storage to keep your Multi-Chain Testnet vault
        session and theme preference.
      </p>
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => decide("essential")}
          className="pe-press cursor-pointer rounded-lg border border-[var(--pe-border-strong)] px-3 py-1.5 font-medium text-[var(--pe-ink)] hover:bg-[var(--pe-rail)]"
        >
          Essential only
        </button>
        <button
          type="button"
          onClick={() => decide("all")}
          className="pe-press cursor-pointer rounded-lg bg-[var(--pe-invert-bg)] px-3 py-1.5 font-semibold text-[var(--pe-invert-ink)] hover:opacity-90"
        >
          Accept
        </button>
      </div>
    </div>
  );
}

export function FloatingUtilities() {
  const pathname = usePathname();
  const isImmersive =
    pathname === "/" ||
    pathname === "/login" ||
    pathname === "/signup" ||
    pathname.startsWith("/dashboard");
  const [showTop, setShowTop] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState<"idle" | "error" | "sent">("idle");
  const [errorText, setErrorText] = useState("");

  useEffect(() => {
    if (isImmersive) return;
    const observerTarget = document.getElementById("scroll-sentinel");
    if (!observerTarget) return;
    const observer = new IntersectionObserver(
      (entries) => {
        setShowTop(!entries[0].isIntersecting);
      },
      { threshold: 0 }
    );
    observer.observe(observerTarget);
    return () => observer.disconnect();
  }, [isImmersive]);

  if (isImmersive) return null;

  function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !email.includes("@") || message.trim().length < 5) {
      setStatus("error");
      setErrorText("Enter your name, a valid email, and a short message.");
      return;
    }
    setStatus("sent");
    setErrorText("");
    setName("");
    setEmail("");
    setMessage("");
  }

  return (
    <div className="no-print fixed right-4 bottom-4 z-40 flex flex-col items-end gap-2.5">
      {contactOpen && (
        <div
          role="dialog"
          aria-label="Contact PayEven"
          className="pe-modal mb-1 w-[310px] rounded-2xl border border-[var(--pe-border-strong)] bg-[var(--pe-card)] p-4 text-[var(--pe-ink)]"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Contact PayEven</h3>
            <button
              type="button"
              onClick={() => setContactOpen(false)}
              aria-label="Close contact panel"
              className="cursor-pointer rounded p-1 text-[var(--pe-muted)] hover:text-[var(--pe-ink)]"
            >
              <X size={15} />
            </button>
          </div>

          <div className="mt-3 flex flex-col gap-1.5 border-b border-[var(--pe-border)] pb-3 text-xs">
            <a
              href="mailto:hello@payeven.app"
              className="inline-flex items-center gap-2 text-[var(--pe-ink)] hover:underline"
            >
              <EnvelopeSimple size={14} />
              <span>hello@payeven.app</span>
            </a>
            <a
              href="tel:+2348007293836"
              className="inline-flex items-center gap-2 text-[var(--pe-ink)] hover:underline"
            >
              <Phone size={14} />
              <span>+234 800 729 3836</span>
            </a>
          </div>

          {status === "sent" ? (
            <div className="mt-3 flex items-start gap-2 rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-rail)] p-3 text-xs">
              <Check size={15} weight="bold" className="mt-0.5 shrink-0" />
              <div>
                <p className="font-medium">Message received.</p>
                <p className="mt-0.5 text-[var(--pe-muted)]">
                  We reply within one business day.
                </p>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSend} className="mt-3 space-y-2.5">
              <div className="flex flex-col gap-1">
                <label htmlFor="contact-name" className="text-[11px] font-medium">
                  Name
                </label>
                <input
                  id="contact-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-bg)] px-2.5 py-1.5 text-xs outline-none"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="contact-email" className="text-[11px] font-medium">
                  Email
                </label>
                <input
                  id="contact-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-bg)] px-2.5 py-1.5 text-xs outline-none"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="contact-msg" className="text-[11px] font-medium">
                  Message
                </label>
                <textarea
                  id="contact-msg"
                  rows={2}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="rounded-lg border border-[var(--pe-border-strong)] bg-[var(--pe-bg)] px-2.5 py-1.5 text-xs outline-none"
                />
              </div>

              {status === "error" && (
                <p className="text-[11px] font-medium text-[var(--pe-ink)] underline">
                  {errorText}
                </p>
              )}

              <button
                type="submit"
                className="pe-press w-full cursor-pointer rounded-lg bg-[var(--pe-invert-bg)] py-1.5 text-xs font-semibold text-[var(--pe-invert-ink)] hover:opacity-90"
              >
                Send message
              </button>
            </form>
          )}
        </div>
      )}

      <div className="flex items-center gap-2">
        {showTop && (
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            aria-label="Scroll to top"
            className="pe-press flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-[var(--pe-border-strong)] bg-[var(--pe-card)] text-[var(--pe-ink)] hover:bg-[var(--pe-rail)]"
          >
            <ArrowUp size={16} weight="bold" />
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            setContactOpen((v) => !v);
            setStatus("idle");
          }}
          aria-label="Open contact support"
          className="pe-press flex h-10 items-center gap-2 cursor-pointer rounded-full bg-[var(--pe-invert-bg)] px-4 text-xs font-semibold text-[var(--pe-invert-ink)] hover:opacity-90"
        >
          <ChatCircle size={15} weight="bold" />
          <span>Contact</span>
        </button>
      </div>
    </div>
  );
}
