# PayEven - Smart Virtual Cards, Automated Bills & Yield Treasury on Stellar

Built for **Zura Hack: Beta Edition** (Dec 7–20, 2026) and architected for **Stellar Blockchain** hackathons.

## What PayFair Does

Most people lose money quietly in three ways: forgotten subscriptions keep draining their main card, budgeted cash sits idle earning nothing, and repetitive bills/payroll/group batches (like JAMB candidate lists) eat up hours of manual work.

**PayFair** fixes all three in one cohesive product:
1. **Main Vault + Up to 10 Purpose-Isolated Virtual Sub-Cards:** Isolate Spotify, X, Instagram, TikTok, Airtel WiFi, or Monthly Payroll on separate sub-cards so your main vault is never exposed.
2. **Activity-Aware AI Subscription Guard:** Monitors connected app activity. When you stop using an app (e.g., 24 days of zero Spotify logins before renewal), PayFair alerts you, freezes that specific sub-card, and blocks upcoming charges.
3. **Idle-Money Auto-Sweep to Stellar Yield Vault:** Whenever a sub-card is frozen or idle, PayFair sweeps that unused budget into your **Stellar Yield Vault (+14.5% APY)** and settles the sweep on **Stellar Testnet**.
4. **Tagged Recurring & Batch Payouts (`Airtel WiFi`, `Monthly Salary`, `JAMB Batch`):** Paste a messy candidate or payroll list → PayFair's AI cleans duplicates, computes totals, executes an **atomic multi-operation Stellar batch payout**, and archives structured batch receipts.
5. **Ask-First Mode vs. Signed Turbo Autonomous Mode + Kill Switch:** Defaults to asking permission before moving a kobo. Opting into **Turbo Mode** requires signing an explicit Autonomy Agreement whose SHA-256 hash is anchored on Stellar Testnet — revocable anytime with one tap via the **Emergency Kill Switch**.

---

## Monorepo Architecture

```text
payfair/
├── apps/
│   ├── web/                    # Next.js 15 (App Router) + TypeScript + Tailwind CSS v4 + Motion + Phosphor Icons
│   └── api/                    # Express + TypeScript + Node SQLite + Zod + Stellar SDK + AI/Storage/Issuer Providers
├── contracts/
│   └── payfair-vault/          # Soroban Rust smart contract (10-card cap, freeze, yield sweep, Turbo delegation & Kill Switch)
├── packages/
│   └── shared/                 # Shared TypeScript types, Zod schemas, currency & Stellar helpers
└── docs/                       # Design documentation
```

---

## Live Working Systems vs. Pseudo / Sandbox Layers (Transparency)

| Layer | Status | Details |
|---|---|---|
| **Stellar Testnet Vault & Friendbot** | **100% Live** | Real Testnet keypairs funded via official Friendbot + Freighter wallet connect |
| **Atomic Batch Payouts & Yield Sweeps** | **100% Live** | Real `@stellar/stellar-sdk` Testnet transactions verifiable on Stellar Expert |
| **Signed Turbo Agreement & Kill Switch** | **100% Live** | SHA-256 agreement hash anchored/revoked via Stellar `ManageData` operations |
| **Soroban Policy Vault Contract** | **Included (Rust/WASM)** | Complete contract + unit tests in `contracts/payfair-vault/` ready for `stellar contract deploy` |
| **10-Card Policy Engine & AI Scanner** | **100% Live** | Hard 10-card limit, freeze/decline charge simulator, AI reasoning & batch list parser |
| **Virtual Visa/Mastercard Issuing** | **Pseudo / Sandbox Adapter** | Luhn-valid pseudo cards behind `CardIssuerProvider` — structured to swap in Sudo Africa / Maplerad / Stripe Issuing post-KYB |
| **Mobile App Screen-Time Telemetry** | **Interactive Simulator** | Interactive Connected App Activity sliders + webhook-ready API so judges can trigger inactivity live |
| **Media & Receipt Storage** | **Pluggable Adapter** | Supports **Cloudinary**, **Cloudflare R2**, and zero-config local storage |

---

## Quick Start (Zero External Keys Required)

```bash
npm install
npm run build -w @payfair/shared
npm run dev
```

- **Frontend:** `http://localhost:3000`
- **Backend API:** `http://localhost:4000/api/health`
- **Tests:** `npm test`

Copy `.env.example` to `.env` if you want to plug in `GEMINI_API_KEY`, `CLOUDINARY_*`, or Cloudflare `R2_*` credentials.

---

## Open-Source Libraries, APIs & Tools Credited (Zura Hack Rule 03)

- **Frontend:** Next.js 15, React 19, Tailwind CSS v4, Motion (`motion/react`), Phosphor Icons (`@phosphor-icons/react`), `@stellar/freighter-api`
- **Backend:** Express, TypeScript, Zod, Node.js built-in SQLite (`node:sqlite`), `@stellar/stellar-sdk`
- **Blockchain:** Stellar Testnet Horizon API, Stellar Friendbot, Stellar Soroban SDK (`soroban-sdk`)
- **AI Assistance:** Built with AI-assisted development and Gemini API integration support
