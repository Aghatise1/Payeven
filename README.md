# PayEven — Autonomous Payouts, Prepaid Virtual Cards & Multi-Chain Testnet Wallet

> **Built starting December 7, 2026.** Local repo folder: `payfair` · Public product brand: **PayEven**.
> Installable PWA (desktop & mobile) backed by Next.js 15, TypeScript Express, SQLite + Supabase Postgres migrations, Stellar Testnet / Soroban, and CoinGecko market intelligence.

---

## The Problem
Managing recurring bills, team/crew payouts, subscriptions, and crypto test wallets across multiple platforms creates silent money leaks:
1. **Forgotten free trials & idle subscriptions** auto-renew because everything sits on one primary card.
2. **Manual crew payouts & bills** are error-prone and lack auditable single-approval receipts.
3. **Sending crypto blindly** without checking live mainnet liquidity or token identity leads to costly mistakes.

## What PayEven Does
- **Approval-First Crew Payouts & Bills (Stellar Testnet / Soroban):** Preview a recurring bill or multi-recipient crew payout, approve it once (or enable signed Turbo Guardrails with an instant Kill Switch), and settle on **Stellar Testnet** with verifiable **Stellar Expert** transaction links and printable/JSON receipts.
- **Prepaid Virtual Debit Cards (Sandbox):** Up to 10 merchant-locked prepaid cards (`Entertainment`, `Editing`, `Rent & Utilities`, `Food`, `Social`) with monthly caps, 14-day idle detection, and one-tap freeze + sweep.
- **Bob AI Treasury Assistant:** One conversational assistant (OpenAI / Gemini adapter + deterministic local fallback) that drafts bills, audits idle plans, checks coverage, and respects per-account isolation.
- **Multi-Chain Testnet Wallet + CoinGecko Pre-Send Intelligence *(Dedicated module built Dec 8, 2026)*:**
  - Generates isolated on-device/vault Testnet addresses for **Stellar Testnet**, **Solana Devnet** (real Ed25519 Base58), **Ethereum Sepolia**, **Base Sepolia**, **Polygon Amoy**, **TON Testnet**, and **Sui Testnet**.
  - Live public Testnet RPC balance sync (`POST /api/vault/:vaultId/wallets/sync`) + on-chain Testnet faucets (Stellar Friendbot, Solana Devnet `requestAirdrop`, Sui Testnet gas faucet).
  - **Pre-Send Token Check powered by [CoinGecko](https://www.coingecko.com):** Before sending any token (including long-tail Solana SPL mint addresses, `SOL`, `JUP`, `BONK`, `WIF`, `XLM`), PayEven queries CoinGecko for live mainnet USD price, 24h change, and liquidity — strictly separated from valueless Testnet balances.
- **Account Security & Privacy:** Per-user vault ownership isolation (`401`/`403`), mandatory 4-digit App PIN (`423 Locked` server enforcement + auto-verify on 4th digit + configurable idle lock), WebAuthn Passkey enrollment, PBKDF2 + AES-256-GCM encrypted wallet backup, and PKCE Google OAuth via Supabase.

---

## Honest Disclosure: Live On-Chain vs Simulated Features

| Feature | Status | Details |
|---|---|---|
| **Stellar Testnet Wallet & Friendbot** | **Live On-Chain** | Real `@stellar/stellar-sdk` Ed25519 keypairs, Horizon Testnet RPC, and `friendbot.stellar.org` funding. |
| **Stellar Testnet Payouts & Receipts** | **Live On-Chain** | Submits real Testnet transactions and generates matching receipts with Stellar Expert links. |
| **Solana Devnet / Sui Testnet Faucets & 7-Chain RPC Sync** | **Live On-Chain (with fallback)** | Calls `api.devnet.solana.com` (`requestAirdrop` / `getBalance`), `faucet.testnet.sui.io`, and public EVM/TON Testnet RPCs; falls back cleanly to clearly labeled sandbox credits when public faucets rate-limit. |
| **CoinGecko Pre-Send Token Intelligence** | **Live Mainnet Market Data** | Queries CoinGecko v3 API (`simple/price`, `simple/token_price/solana`, `search`). Kept strictly separate from valueless Testnet balances. Market data by [CoinGecko](https://www.coingecko.com). |
| **Prepaid Virtual Cards & 14.5% APY Yield** | **Simulated / Sandbox** | Card issuance, merchant charges, and 14.5% APY yield projections are sandbox simulations; **not** live bank payouts or real mainnet yield. |
| **Smart Contracts (`contracts/`)** | **Testnet Vaults** | Rust/Soroban (`contracts/payfair-vault`), Solidity EVM (`contracts/evm/PayEvenVault.sol`), Sui Move (`contracts/sui`), Solana Anchor (`contracts/solana`), TON Tact (`contracts/ton`). |

---

## Quick Start (Local Development)

### Prerequisites
- Node.js 24+ and npm 10+

### 1. Install & Configure
```bash
npm install
cp .env.example apps/api/.env
```
Optional keys in `apps/api/.env` (the app runs locally even without them):
- `OPENAI_API_KEY` or `GEMINI_API_KEY` — live conversational Bob
- `COINGECKO_API_KEY` or `COINGECKO_PRO_API_KEY` — higher-rate CoinGecko market data
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` — Postgres migrations (`supabase/migrations/0001_payeven_core.sql`) & Google OAuth

### 2. Build & Run
```bash
npm run build -w @payfair/shared
npm run build -w @payfair/api
npm run build -w @payfair/web

# Terminal 1 — API (http://localhost:4000)
npm run start -w @payfair/api

# Terminal 2 — Web PWA (http://localhost:3000)
npm run start -w @payfair/web
```

### 3. Typecheck & Tests
```bash
npm run typecheck
npm test
```

---

## Attribution
- **Market Data:** Live mainnet token prices, 24h changes, and liquidity metrics are powered by **[CoinGecko](https://www.coingecko.com)**.
- **Blockchain Tooling:** Built with `@stellar/stellar-sdk`, Stellar Horizon Testnet, Soroban, and public Testnet RPCs.
- **AI Assistance:** Built with AI-assisted engineering and reviewed/tested end-to-end locally.

## Long Tail demo · Solana bill checkout

### What changed from 1 December 2026

PayEven already had household budgeting, Bob and a multi-network wallet. For Long Tail we added a USD-to-SOL bill checkout, short-lived quotes, Phantom signing, Devnet receipt verification and a shared payment window inside the signed-in app. Try “Pay my $17 bill with Solana” in chat, or select Wallet → Send → Phantom. For a single-recipient bill, choose Pay with SOL. Bills use the demo wallet rate of ₦1,550 per USD and remain scheduled after a test transfer. Check the destination before signing.

![Send SOL with a Devnet recipient](docs/solana/checkout.png)
![A live SOL quote before Phantom approval](docs/solana/quote.png)

### Run the checkout

Follow Quick Start above. Set NEXT_PUBLIC_API_URL to the API origin at build time for a hosted backend. For local development the default is http://localhost:4000. Run `node --import tsx --test apps/web/src/lib/solanaCheckout.test.ts` from the repository root to check the quote, wallet alterations and receipt matching.


Sign in to PayEven and unlock your account in a browser with Phantom. Open Wallet → Send → Phantom (or Send SOL with Phantom if you have no PayEven wallet). Enable Solana Devnet in
Phantom, fund a test wallet with Devnet SOL, and enter a second Solana wallet
address as the recipient. Request a quote and review the amount before signing.
Use the receipt's explorer link to check the recipient and the confirmed transfer.

### How CoinGecko API is used

The in-app payment window uses the existing backend's
CoinGecko SOL/USD lookup to calculate a short-lived SOL quote from a sample USD
bill. Configure `COINGECKO_PRO_API_KEY` (Analyst or another paid plan) or
`COINGECKO_API_KEY` (Demo plan) on the API server. A provider error blocks new
quotes. The key stays on the server.

### How Solana is used

Phantom signs the exact quoted transfer. The app broadcasts to Solana Devnet
and compares the confirmed transfer's sender, recipient and lamports with the
quote before showing a receipt. The mainnet price is a reference and the demo
does not settle a real bill. Devnet SOL has no monetary value.

[Example confirmed Devnet transaction](https://explorer.solana.com/tx/623zWBcdewW8Zxg3k14nR8UeLiYT18spsikk3Evy2e5b2DFMRD39UyFscQ7zos47Cz5kuewU47Z3xVu598o5m9rk?cluster=devnet) · 0.518582541 SOL sent, 0.00008 SOL fee. The screenshots show a later quote. Bob’s simulated portfolio approvals are separate from this transfer. This checkout does not exchange tokens or bridge networks.
