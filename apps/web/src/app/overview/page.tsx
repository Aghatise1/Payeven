import Link from "next/link";
import { ArrowRight } from "@phosphor-icons/react/dist/ssr";
import { FaqAccordion } from "@/components/FaqAccordion";
import { HeroCardPreview } from "@/components/HeroCardPreview";
import { Navbar, PayEvenMark } from "@/components/Navbar";
import { ScrollProgressBar } from "@/components/SiteUtilities";

export default function HomePage() {
  return (
    <div className="min-h-screen bg-[var(--pe-bg)] text-[var(--pe-ink)]">
      <ScrollProgressBar />
      <Navbar />

      <main id="main-content">
        {/* Minimalist Split-Screen Hero */}
        <section className="min-h-[calc(100dvh-60px)] border-b border-[var(--pe-border)]">
          <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-14 px-5 pt-16 pb-20 sm:px-8 lg:grid-cols-12 lg:pt-24">
            <div className="lg:col-span-6">
              <h1 className="text-4xl font-semibold leading-[1.06] tracking-[-0.035em] sm:text-5xl lg:text-[58px]">
                Ten quiet cards.
                <br />
                Zero wasted money.
              </h1>

              <p className="mt-5 max-w-[42ch] text-base leading-relaxed text-[var(--pe-muted)] sm:text-lg">
                PayEven watches your subscriptions, freezes unused cards before
                renewal, pays recurring bills, and sweeps idle cash into Stellar
                yield.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link
                  href="/dashboard"
                  className="pe-press inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[var(--pe-accent)] px-5 py-3 text-sm font-semibold text-[var(--pe-accent-ink)] hover:opacity-90"
                >
                  <span>Open Vault</span>
                  <ArrowRight size={16} weight="bold" />
                </Link>
                <a
                  href="#how-it-works"
                  className="pe-press inline-flex items-center whitespace-nowrap rounded-lg border border-[var(--pe-border-strong)] px-5 py-3 text-sm font-medium text-[var(--pe-ink)] hover:bg-[var(--pe-rail)]"
                >
                  How it works
                </a>
              </div>
            </div>

            <div className="lg:col-span-6">
              <HeroCardPreview />
            </div>
          </div>
        </section>

        {/* How it works: clean 3-column hairline band (zero card clutter) */}
        <section
          id="how-it-works"
          className="border-b border-[var(--pe-border)] py-20 sm:py-24"
        >
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <h2 className="max-w-xl text-2xl font-semibold tracking-[-0.025em] sm:text-3xl">
              Every Naira either pays for what you use or earns yield.
            </h2>

            <div className="mt-12 grid grid-cols-1 divide-y divide-[var(--pe-border)] border-t border-[var(--pe-border)] md:grid-cols-3 md:divide-x md:divide-y-0">
              <div className="py-7 md:pr-8 md:pt-8 md:pb-2">
                <h3 className="text-base font-semibold">
                  Isolate up to 10 cards
                </h3>
                <p className="mt-2.5 text-sm leading-relaxed text-[var(--pe-muted)]">
                  Keep your main vault private. Give Spotify, Instagram, X, and
                  monthly bills separate cards with their own spending caps.
                </p>
              </div>

              <div className="py-7 md:px-8 md:pt-8 md:pb-2">
                <h3 className="text-base font-semibold">
                  Freeze unused apps early
                </h3>
                <p className="mt-2.5 text-sm leading-relaxed text-[var(--pe-muted)]">
                  PayEven monitors connected app activity and warns you before a
                  forgotten subscription bills you again.
                </p>
              </div>

              <div className="py-7 md:pl-8 md:pt-8 md:pb-2">
                <h3 className="text-base font-semibold">
                  Sweep idle funds to Yield
                </h3>
                <p className="mt-2.5 text-sm leading-relaxed text-[var(--pe-muted)]">
                  Unspent card budgets move automatically to your Stellar Yield
                  Vault with verifiable Testnet transaction receipts.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Bills & Yield: asymmetric 2-column editorial layout */}
        <section
          id="bills"
          className="border-b border-[var(--pe-border)] py-20 sm:py-24"
        >
          <div className="mx-auto grid max-w-6xl grid-cols-1 gap-12 px-5 sm:px-8 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <h2 className="text-2xl font-semibold tracking-[-0.025em] sm:text-3xl">
                Simple bills, transparent yield, and strict permission control.
              </h2>
              <p className="mt-4 max-w-[38ch] text-sm leading-relaxed text-[var(--pe-muted)]">
                Built on Stellar Testnet with a Rust Soroban vault contract so
                every batch payout, yield sweep, and autonomy cap is verifiable.
              </p>
            </div>

            <div className="divide-y divide-[var(--pe-border)] border-t border-[var(--pe-border)] lg:col-span-7 lg:border-t-0">
              <div className="py-6 lg:pt-0">
                <h3 className="text-base font-semibold">
                  Recurring bills and bulk payouts
                </h3>
                <p className="mt-2 max-w-[56ch] text-sm leading-relaxed text-[var(--pe-muted)]">
                  Schedule monthly Airtel WiFi, staff salaries, or paste a list
                  of student exam registrations. PayEven strips duplicates and
                  executes the batch in one atomic Stellar transaction.
                </p>
              </div>

              <div className="py-6">
                <h3 className="text-base font-semibold">
                  Ask-First default with signed Turbo Mode
                </h3>
                <p className="mt-2 max-w-[56ch] text-sm leading-relaxed text-[var(--pe-muted)]">
                  Nothing moves without your tap unless you sign the explicit
                  autonomy agreement in Settings. Revoke autonomy anytime with a
                  single Kill Switch.
                </p>
              </div>

              <div className="py-6 pb-0">
                <h3 className="text-base font-semibold">
                  Honest hackathon architecture
                </h3>
                <p className="mt-2 max-w-[56ch] text-sm leading-relaxed text-[var(--pe-muted)]">
                  Stellar Testnet funding, Yield sweeps, atomic batch payouts,
                  and Soroban contract rules are real. Virtual cards run behind
                  a clean sandbox adapter ready for Sudo Africa or Maplerad.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Expandable FAQ */}
        <section
          id="faq"
          className="border-b border-[var(--pe-border)] py-20 sm:py-24"
        >
          <div className="mx-auto grid max-w-6xl grid-cols-1 gap-10 px-5 sm:px-8 lg:grid-cols-12">
            <div className="lg:col-span-4">
              <h2 className="text-2xl font-semibold tracking-[-0.025em] sm:text-3xl">
                Common questions
              </h2>
              <p className="mt-3 text-sm text-[var(--pe-muted)]">
                Straight answers on how PayEven handles your cards, bills, and
                Stellar yield.
              </p>
            </div>
            <div className="lg:col-span-8">
              <FaqAccordion />
            </div>
          </div>
        </section>

        {/* Closing CTA */}
        <section className="py-20">
          <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-5 sm:px-8 md:flex-row md:items-center">
            <div>
              <h2 className="text-2xl font-semibold tracking-[-0.025em]">
                Try the live PayEven vault on Stellar Testnet.
              </h2>
              <p className="mt-2 text-sm text-[var(--pe-muted)]">
                Instant demo vault ready in one click, or connect Freighter.
              </p>
            </div>
            <Link
              href="/dashboard"
              className="pe-press inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-[var(--pe-accent)] px-5 py-3 text-sm font-semibold text-[var(--pe-accent-ink)] hover:opacity-90"
            >
              <span>Open Vault</span>
              <ArrowRight size={16} weight="bold" />
            </Link>
          </div>
        </section>
      </main>

      {/* Clean Footer with working links, clickable email/phone, copyright 2026 & last updated */}
      <footer className="border-t border-[var(--pe-border)] py-12">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <Link
                href="/"
                className="inline-flex items-center gap-2 text-[var(--pe-ink)]"
              >
                <PayEvenMark />
                <span className="text-sm font-semibold">PayEven</span>
              </Link>
              <p className="mt-3 text-xs leading-relaxed text-[var(--pe-muted)]">
                Smart virtual cards, automated bills, and idle-to-yield savings
                on Stellar.
              </p>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-[var(--pe-ink)]">
                Product
              </h3>
              <ul className="mt-3 space-y-2 text-xs text-[var(--pe-muted)]">
                <li>
                  <Link href="/dashboard?tab=cards" className="hover:text-[var(--pe-ink)] hover:underline">
                    Cards
                  </Link>
                </li>
                <li>
                  <Link href="/dashboard?tab=bills" className="hover:text-[var(--pe-ink)] hover:underline">
                    Bills
                  </Link>
                </li>
                <li>
                  <Link href="/dashboard?tab=yield" className="hover:text-[var(--pe-ink)] hover:underline">
                    Yield
                  </Link>
                </li>
                <li>
                  <Link href="/dashboard?tab=settings" className="hover:text-[var(--pe-ink)] hover:underline">
                    Settings
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-[var(--pe-ink)]">
                Resources
              </h3>
              <ul className="mt-3 space-y-2 text-xs text-[var(--pe-muted)]">
                <li>
                  <a href="#how-it-works" className="hover:text-[var(--pe-ink)] hover:underline">
                    How it works
                  </a>
                </li>
                <li>
                  <a href="#faq" className="hover:text-[var(--pe-ink)] hover:underline">
                    FAQ
                  </a>
                </li>
                <li>
                  <a
                    href="https://stellar.expert/explorer/testnet"
                    target="_blank"
                    rel="noreferrer"
                    className="hover:text-[var(--pe-ink)] hover:underline"
                  >
                    Stellar Testnet Explorer
                  </a>
                </li>
              </ul>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-[var(--pe-ink)]">
                Contact
              </h3>
              <ul className="mt-3 space-y-2 text-xs text-[var(--pe-muted)]">
                <li>
                  <a
                    href="mailto:hello@payeven.app"
                    className="hover:text-[var(--pe-ink)] hover:underline"
                  >
                    hello@payeven.app
                  </a>
                </li>
                <li>
                  <a
                    href="tel:+2348007293836"
                    className="hover:text-[var(--pe-ink)] hover:underline"
                  >
                    +234 800 729 3836
                  </a>
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-10 flex flex-col items-start justify-between gap-2 border-t border-[var(--pe-border)] pt-6 text-xs text-[var(--pe-muted)] sm:flex-row sm:items-center">
            <span>&copy; 2026 PayEven. Built for Zura Hack &amp; Stellar.</span>
            <span>Last updated: Dec 7, 2026</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
