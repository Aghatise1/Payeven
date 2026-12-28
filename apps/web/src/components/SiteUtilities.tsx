"use client";

import { useEffect, useMemo, useState, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowUp,
  ChatCircle,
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
  { id: "home", title: "PayEven", subtitle: "Stellar Testnet for freelance producers", category: "Page", href: "/" },
  { id: "demo", title: "Try the demo", subtitle: "Wedding Shoot example", category: "Page", href: "/demo" },
  { id: "chat", title: "Ask Bob", subtitle: "Draft and revise payments", category: "App", href: "/dashboard?tab=chat" },
  { id: "projects", title: "Projects", subtitle: "Client invoices and crew payments", category: "App", href: "/dashboard?tab=projects" },
  { id: "wallet", title: "Wallet", subtitle: "Check XLM and connect Freighter", category: "App", href: "/dashboard?tab=wallet" },
  { id: "activity", title: "Activity", subtitle: "Review invoices and payout receipts", category: "App", href: "/dashboard?tab=activity" },
  { id: "settings", title: "Settings", subtitle: "Account, PIN and security", category: "App", href: "/dashboard?tab=settings" },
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
            className="min-h-11 min-w-11 grid place-items-center rounded text-[var(--pe-muted)] hover:text-[var(--pe-ink)]"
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
        PayEven uses essential local storage to keep your testnet wallet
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
  const contact = useRef<HTMLDialogElement>(null);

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

  return (
    <div className="no-print fixed right-4 bottom-4 z-40 flex flex-col items-end gap-2.5">
        <dialog ref={contact} aria-label="Contact PayEven"
          className="m-auto max-h-[90dvh] w-[min(23rem,92vw)] overflow-auto rounded-2xl border border-[var(--pe-border-strong)] bg-[var(--pe-card-solid)] p-5 text-[var(--pe-ink)] shadow-xl backdrop:bg-black/60">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Contact PayEven</h3>
            <button
              type="button"
              onClick={() => contact.current?.close()}
              aria-label="Close contact panel"
              className="min-h-11 min-w-11 grid place-items-center rounded text-[var(--pe-muted)] hover:text-[var(--pe-ink)]"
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

          <form className="mt-4 space-y-3 text-sm" onSubmit={event=>{
            event.preventDefault();
            const fields=new FormData(event.currentTarget);
            const body=String(fields.get("message")).trim()+"\n\n"+String(fields.get("name")).trim()+"\n"+fields.get("email");
            window.location.href="mailto:hello@payeven.app?subject=PayEven%20support&body="+encodeURIComponent(body);
          }}>
            {["Name","Email","Message"].map(label=>{
              const props={name:label.toLowerCase(),required:true,className:"block mt-1 w-full rounded-xl border border-[var(--pe-border-strong)] bg-[var(--pe-bg)] p-3"};
              return <label key={label} className="block">{label}
                {label==="Message"?<textarea {...props} rows={4} maxLength={700} minLength={5}/>:<input {...props} maxLength={120} type={label==="Email"?"email":"text"}/>}
              </label>;
            })}
            <p className="text-xs text-[var(--pe-muted)]">Review and send in your email app. Never include a PIN or wallet secret.</p>
            <button type="submit" className="min-h-11 w-full rounded-xl bg-[var(--pe-invert-bg)] font-semibold text-[var(--pe-invert-ink)]">Open email draft</button>
          </form>
        </dialog>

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
          onClick={() => contact.current?.showModal()}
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
