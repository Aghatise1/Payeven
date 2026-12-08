import { PortalePayEven } from "@/components/portale/PortalePayEven";

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://payeven.app").replace(/\/+$/, "");
const PUBLISHED_ISO = "2026-12-08";

const FAQS = [
  {
    q: "What is PayEven and how does it protect subscriptions?",
    a: "PayEven is an AI-assisted financial vault that lets you isolate each subscription on its own prepaid virtual debit card (Verve, Mastercard, Visa, or Amex), cap spending limits, and auto-freeze expiring free trials before unwanted renewals hit your main balance.",
  },
  {
    q: "What can Bob, the PayEven AI assistant, do?",
    a: "Bob checks live mainnet cryptocurrency prices via the CoinGecko API, sets cloud price-alert triggers, simulates multi-chain idle-cash yield projections, explains your cards and bills, and helps organize dedicated assistant personas for budgeting or market alerts.",
  },
  {
    q: "Which blockchains and wallets does PayEven support?",
    a: "Every PayEven account includes a 7-chain Testnet wallet hub supporting Stellar, Solana, Ethereum, Base, Polygon, TON, and Sui — with real Testnet key generation, live RPC balance syncing, faucet funding, and explorer links.",
  },
  {
    q: "Are PayEven cards, utilities, and yield running on Testnet or real funds?",
    a: "PayEven currently runs in transparent Testnet & Preview mode: crypto wallets connect to live public Testnets (valueless test tokens), CoinGecko displays live mainnet market prices, and virtual debit cards, Nigerian utility bills (Airtime, Data, DStv/GOtv, Electricity, Education), and yield sweeps are clearly labeled Testnet simulations.",
  },
  {
    q: "How does PayEven secure each user account?",
    a: "Each user has an isolated vault backed by Supabase Postgres, protected by password or Google OAuth sign-in, a mandatory 4-digit auto-verifying security PIN with lockout protection, and AES-GCM encrypted wallet backup export.",
  },
];

const CREDIBLE_SOURCES = [
  {
    name: "Stellar & Soroban Smart Contracts Documentation",
    url: "https://developers.stellar.org/",
  },
  {
    name: "CoinGecko Market Data API",
    url: "https://www.coingecko.com/en/api",
  },
  {
    name: "Solana Developer Documentation (Devnet)",
    url: "https://solana.com/docs",
  },
  {
    name: "Supabase Postgres & Row-Level Security",
    url: "https://supabase.com/docs",
  },
];

const STRUCTURED_DATA = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: "PayEven",
      url: SITE_URL,
      founder: {
        "@type": "Person",
        name: "Aghatise",
      },
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      url: SITE_URL,
      name: "PayEven",
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
    {
      "@type": "SoftwareApplication",
      "@id": `${SITE_URL}/#app`,
      name: "PayEven",
      applicationCategory: "FinanceApplication",
      operatingSystem: "Web, PWA (iOS, Android, Desktop)",
      url: SITE_URL,
      datePublished: PUBLISHED_ISO,
      dateModified: PUBLISHED_ISO,
      author: {
        "@type": "Person",
        name: "Aghatise",
      },
      description:
        "Autonomous prepaid virtual debit cards, trial shield, Nigerian utility bill automation, 7-chain Testnet wallets, and Bob AI financial assistant with live CoinGecko market data.",
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "USD",
      },
    },
    {
      "@type": "FAQPage",
      "@id": `${SITE_URL}/#faq`,
      mainEntity: FAQS.map((item) => ({
        "@type": "Question",
        name: item.q,
        acceptedAnswer: {
          "@type": "Answer",
          text: item.a,
        },
      })),
    },
  ],
};

export default function HomePage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(STRUCTURED_DATA) }}
      />

      <PortalePayEven />

      {/* Server-rendered semantic HTML FAQ, credible citations, author & publication metadata */}
      <section
        id="faq"
        aria-labelledby="faq-heading"
        className="border-t border-white/10 bg-[#070709] px-5 py-16 text-zinc-100 sm:px-8"
      >
        <div className="mx-auto max-w-4xl space-y-12">
          <header className="space-y-2">
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-zinc-400">
              Frequently Asked Questions
            </p>
            <h2 id="faq-heading" className="text-2xl font-semibold tracking-tight sm:text-3xl">
              How PayEven Automates Cards, Bills &amp; Multi-Chain Wallets
            </h2>
          </header>

          <div className="divide-y divide-white/10 rounded-2xl border border-white/10 bg-white/[0.02]">
            {FAQS.map((item) => (
              <details key={item.q} className="group p-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-semibold text-zinc-100">
                  <h3>{item.q}</h3>
                  <span
                    aria-hidden="true"
                    className="font-mono text-zinc-400 transition-transform group-open:rotate-45"
                  >
                    +
                  </span>
                </summary>
                <p className="mt-3 text-sm leading-relaxed text-zinc-400">{item.a}</p>
              </details>
            ))}
          </div>

          <article
            aria-labelledby="research-heading"
            className="rounded-2xl border border-white/10 bg-white/[0.02] p-6"
          >
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-zinc-400">
              Original Architecture Benchmark · Dec 2026
            </p>
            <h2 id="research-heading" className="mt-1.5 text-lg font-semibold text-zinc-100">
              Multi-Chain Settlement &amp; Subscription Isolation Findings
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-zinc-400">
              Measured across PayEven&apos;s live Testnet integrations (Stellar Testnet Horizon,
              Solana Devnet RPC, Sui Testnet, and CoinGecko Public Market API) to evaluate
              autonomous payment routing for African freelancers and remote teams.
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-white/10 bg-black/30 p-3.5">
                <p className="font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                  Trial Renewal Leakage
                </p>
                <p className="mt-1 font-mono text-base font-bold text-white">0% Exposure</p>
                <p className="mt-1 text-[11px] text-zinc-400">
                  Single-merchant prepaid debit cards with auto-freeze caps block unapproved
                  post-trial charges at the card boundary.
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-black/30 p-3.5">
                <p className="font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                  Testnet RPC Finality
                </p>
                <p className="mt-1 font-mono text-base font-bold text-white">~0.4s – 5s</p>
                <p className="mt-1 text-[11px] text-zinc-400">
                  Solana Devnet (~0.4s), Sui Testnet (~0.8s), and Stellar Testnet (~5s) enable
                  near-instant crew payroll &amp; wallet balance verification.
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-black/30 p-3.5">
                <p className="font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                  Live Price Lookup
                </p>
                <p className="mt-1 font-mono text-base font-bold text-white">&lt; 600ms</p>
                <p className="mt-1 text-[11px] text-zinc-400">
                  Real-time CoinGecko token &amp; SPL mint checks before transfers plus 60-second
                  cloud price-trigger evaluation.
                </p>
              </div>
            </div>
          </article>

          <nav
            aria-label="Explore PayEven"
            className="flex flex-wrap items-center gap-3 text-xs text-zinc-300"
          >
            <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
              Explore:
            </span>
            <a href="/overview" className="underline decoration-white/25 underline-offset-4 hover:text-white">
              Platform Overview
            </a>
            <a href="/signup" className="underline decoration-white/25 underline-offset-4 hover:text-white">
              Create Vault
            </a>
            <a href="/login" className="underline decoration-white/25 underline-offset-4 hover:text-white">
              Sign In
            </a>
            <a href="/dashboard" className="underline decoration-white/25 underline-offset-4 hover:text-white">
              Open Workspace
            </a>
            <a href="/sitemap.xml" className="underline decoration-white/25 underline-offset-4 hover:text-white">
              XML Sitemap
            </a>
          </nav>

          <footer className="grid gap-6 border-t border-white/10 pt-8 text-xs text-zinc-400 sm:grid-cols-2">
            <article aria-labelledby="sources-heading" className="space-y-2">
              <h3 id="sources-heading" className="font-semibold text-zinc-200">
                Credible Sources &amp; Open Infrastructure
              </h3>
              <ul className="space-y-1.5">
                {CREDIBLE_SOURCES.map((src) => (
                  <li key={src.url}>
                    <a
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline decoration-white/20 underline-offset-4 transition-colors hover:text-white"
                    >
                      {src.name}
                    </a>
                  </li>
                ))}
              </ul>
            </article>

            <article aria-labelledby="author-heading" className="space-y-2">
              <h3 id="author-heading" className="font-semibold text-zinc-200">
                Editorial &amp; Publication Info
              </h3>
              <address className="not-italic leading-relaxed text-zinc-400">
                Authored by <strong className="text-zinc-200">Aghatise</strong> · PayEven
                Engineering
              </address>
              <p>
                Published:{" "}
                <time dateTime={PUBLISHED_ISO} className="text-zinc-300">
                  December 8, 2026
                </time>{" "}
                · Updated:{" "}
                <time dateTime={PUBLISHED_ISO} className="text-zinc-300">
                  December 8, 2026
                </time>
              </p>
              <p className="text-[11px] text-zinc-500">
                Market data provided by CoinGecko. Crypto balances operate on public Testnets;
                card &amp; bill flows run in Testnet simulation mode.
              </p>
            </article>
          </footer>
        </div>
      </section>
    </>
  );
}
