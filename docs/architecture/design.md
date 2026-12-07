# PayFair — Design Document

**Date:** 2026-12-07  
**Project:** PayFair — AI Money Guard, 10 Virtual Sub-Cards & Autonomous Yield Treasury on Stellar  
**Target Events:**
1. **Zura Hack: Beta Edition** (Dec 7–20, 2026 · Primary Track: `01 AI and agents`, strong crossover into `02 Fintech and payments`)
2. **Upcoming Stellar Blockchain Hackathon** (reusable, Stellar-native & Soroban-powered architecture)

---

## 1. Intent & The Why

Most people lose money silently in three ways: forgotten subscriptions keep charging their main card, budgeted cash sits idle earning nothing, and recurring or group payments (bills, salaries, school/exam batches) require repetitive manual work.

Meanwhile, existing platforms leave a wide gap:
- **AI Agent Payment vaults (e.g., PayBox)** secure *who* can pay with scoped limits, but are built for USD/global crypto rails and check *permission*, never *real-world waste or purpose*.
- **Nigerian fintechs and exchanges (e.g., Moniepoint, Bitget)** move money, but expose users to single-card risk, silent subscription leaks, zero idle-budget optimization, and high friction for structured payouts.

**PayFair** solves all three in one cohesive product: an AI treasury agent backed by **1 Main Vault + up to 10 isolated Virtual Sub-Cards** on the **Stellar blockchain**. The agent monitors connected app activity, catches unused subscriptions before renewal, freezes that specific sub-card, automatically sweeps the idle budget into a **Yield Vault**, and handles tagged recurring/batch payouts (`Airtel WiFi`, `Monthly Salary`, `JAMB Batch`) under either **Ask-First Mode** or an explicitly signed **Turbo Autonomous Mode**.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
1. **Main Vault + Up to 10 Virtual Sub-Cards (Hard Cap: 10/account):**
   - One Main Vault funds up to 10 isolated pseudo-virtual sub-cards, each dedicated to a specific subscription, bill, or task (e.g., Spotify, X Premium, TikTok, Instagram, Netflix, Airtel WiFi, Monthly Salary, JAMB Batch).
   - Realistic visual card design (masked/revealable pseudo PAN, expiry, CVV, cardholder/label, spend cap, current balance, `ACTIVE` / `WARNING` / `FROZEN` status, linked service/tag).
   - Users can test a simulated merchant charge on any card and watch a frozen card reject it live.
2. **Activity-Aware AI Subscription Guard:**
   - Users connect apps/services (Spotify, X, TikTok, Instagram, Netflix, etc.) to specific sub-cards.
   - Because a web app cannot read private mobile OS screen time, PayFair provides an interactive **Connected Activity Monitor** (combining pluggable webhook/OAuth hooks with live activity simulation controls — e.g., days since last login/post, usage frequency) so judges can trigger inactivity live.
   - When the AI agent detects sustained inactivity before an upcoming billing date, it raises an actionable alert, recommends freezing the sub-card, and explains the savings + projected yield in plain English.
3. **Idle-Money Auto-Sweep to Yield Vault:**
   - When a sub-card is frozen — or when budgeted cash sits idle on a sub-card past a configurable idle window — PayFair sweeps that balance from the sub-card allocation into the **Yield Vault**.
   - The Yield Vault tracks principal, live APY accrual (simulated institutional/DeFi yield curve, e.g. 14.5% APY), total saved from blocked renewals, and settles sweeps as verifiable **Stellar Testnet** transactions.
4. **Tagged Recurring & Batch Agent Tasks (Create, Tag, Edit, Run, Pause, Delete):**
   - **Recurring Bills** (e.g., tag `Bills` — *"Pay Airtel WiFi on the 1st of every month"*).
   - **People / Payroll Payouts** (e.g., tag `Monthly Salary` — list of recipients with account numbers/Stellar addresses and amounts).
   - **Batch Registration / Group Tasks** (e.g., tag `JAMB Batch` — paste/drop a list of candidates with names, phone numbers, exam details, and amounts; AI agent validates duplicates/missing fields, computes total cost, runs a single atomic Stellar batch payout, and produces structured batch registration receipts).
5. **Two Explicit Permission Modes (Safety + Autonomy):**
   - **Ask-First Mode (Default):** Every AI-proposed action (card freeze, yield sweep, bill payment, salary/JAMB batch) lands in an **Approval Queue** with clear AI reasoning and requires 1-tap user approval.
   - **Turbo Autonomous Mode (Opt-In):** Unlocks only after the user reads and explicitly signs a **Turbo Autonomy Agreement** defining: max per-transaction cap, max monthly cap, allowed action types/tags, and an instant **Emergency Kill Switch**. The SHA-256 hash of the signed agreement is anchored on Stellar Testnet.
6. **Impressive, Zero-Friction Stellar Blockchain Integration:**
   - **One-click Instant Demo Vault (Friendbot)** auto-creates and funds a real Stellar Testnet account so judges with zero crypto setup get live on-chain transactions in seconds.
   - **Optional Freighter Wallet Connect** for Stellar-native users and Stellar hackathon judges.
   - **Real Stellar Native Rails (`@stellar/stellar-sdk`):** Vault funding, idle-to-yield transfers, agreement hash anchoring (Stellar memo/manageData), and **native atomic multi-operation batch transactions** (paying an entire `Monthly Salary` or `JAMB Batch` in one atomic ~5-second Stellar tx) with clickable **Stellar Expert (Testnet)** links.
   - **Custom Soroban Smart Contract (`contracts/payfair-vault`):** Rust/WASM smart contract implementing the 10-sub-card cap, card freeze state, Turbo Mode policy limits, and Yield Vault ledger on Stellar Testnet (with unit tests, deployment script, and graceful fallback to Stellar Native Rails if Soroban RPC is unavailable).
7. **Production-Grade, Judge-Inspectable Full-Stack Codebase:**
   - Clean monorepo separation between frontend (`apps/web`), backend (`apps/api`), smart contract (`contracts/payfair-vault`), and shared schemas (`packages/shared`).
   - Organized media/asset pipeline (`StorageProvider` adapter supporting **Cloudinary** and **Cloudflare R2** via environment variables, with clean local static asset fallback so cloning and running works out of the box).
   - Transparent labeling of **Live Systems** vs. **Pseudo/Sandbox Systems** in both the UI and README (crediting all libraries, APIs, and AI tools per Zura Hack Rule 03).

### Non-Goals
- Legally issuing live Visa/Mastercard cards or processing real Naira bank settlement (requires CAC/CBN/PCI compliance and weeks of KYB approval).
- Building a native Android/iOS app or OS-level mobile screen-time surveillance agent.
- Directly submitting live credentials/forms to the official Nigerian JAMB government portal.
- Holding real mainnet user funds or custodial mainnet DeFi yield.

### Anti-Goals (What Would Make This Fail Even If It Runs)
- **Wallet-gated judging:** Forcing a judge to install Freighter or hunt for testnet faucets before seeing PayFair work.
- **Fake/dead UI buttons:** Any visible card, task, or agent button that doesn't execute a real state change and observable result.
- **Generic chatbot aesthetic:** Reducing PayFair to a plain chat window instead of a tactile, high-craft financial cockpit with living cards and clear visual state transitions.
- **Spaghetti hackathon repo:** Dumping all logic into one unorganized frontend folder when judges explicitly inspect the public GitHub repository.

---

## 3. Approaches Considered & Chosen

| Approach | Summary | Trade-Offs | Status |
|---|---|---|---|
| **1. Pure Web2 Fintech + AI Agent** | Full-stack web app with internal sandbox virtual cards, yield math, and real LLM agent; no blockchain. | Fastest and zero Web3 friction, but doesn't satisfy the goal of reusing this project for a Stellar blockchain hackathon. | Rejected |
| **2A. Stellar Native Rails + AI Agent** | TypeScript full-stack app + `@stellar/stellar-sdk` on Stellar Testnet (Friendbot, Freighter, atomic batch txs, Stellar Expert links) without a custom smart contract. | Very fast and zero Rust toolchain risk, but lacks a custom Soroban smart contract that Stellar hackathon judges specifically look for. | Rejected (kept as automatic runtime fallback) |
| **2B. Soroban Smart Contract + Stellar Native Rails + Real AI Agent** | Full-stack monorepo (`apps/web` + `apps/api` + `contracts/payfair-vault` Soroban Rust contract) combining live Stellar Testnet native batch payouts, Soroban policy/yield vault, Friendbot instant demo onboarding, Freighter connect, pluggable `CardIssuerProvider` sandbox, and real AI agent reasoning. | Highest technical impressiveness for both Zura Hack and a future Stellar hackathon; slightly higher setup complexity for Rust/Soroban compilation, mitigated by clean adapter fallback to Stellar Native Rails. | **Chosen** |
| **3. Live Third-Party Card Sandboxes (Sudo/Maplerad/Stripe Issuing)** | Direct integration with external card-issuing sandboxes. | High risk of KYB/approval queue delays and flaky external sandboxes during judging. Replaced by a clean `CardIssuerProvider` interface so licensed issuers plug in cleanly post-hackathon. | Rejected |

**Why Approach 2B wins:** It preserves 100% of the user's ambitious feature set, delivers real verifiable Stellar Testnet + Soroban proof for a future Stellar hackathon, keeps onboarding frictionless via Friendbot for Zura Hack judges, and stays honest and reliable on card issuance via a realistic pseudo-card sandbox behind a production-ready issuer interface.

---

## 4. Architecture & Decisions

### 4.1 Monorepo Structure (Clean Frontend + Backend + Contract Separation)
```text
payfair/
├── apps/
│   ├── web/                    # Next.js (App Router), TypeScript, Tailwind CSS
│   │   ├── src/app/            # Pages & layouts
│   │   ├── src/components/     # VirtualCard, VaultOverview, AgentFeed, TaskStudio, TurboModal
│   │   ├── src/lib/            # API client, Freighter wallet helper, formatters
│   │   └── public/images/      # Local fallback brand & card visuals
│   └── api/                    # Express + TypeScript REST API backend
│       ├── src/routes/         # /auth, /vault, /cards, /agent, /tasks, /stellar, /media
│       ├── src/services/       # AgentEngine, CardPolicyService, YieldService, TaskRunner
│       ├── src/providers/      # CardIssuerProvider (Sandbox), StellarProvider, StorageProvider (R2/Cloudinary/Local), AIProvider (LLM + deterministic fallback)
│       ├── src/db/             # Prisma schema, SQLite (dev/demo) / PostgreSQL (prod) + rich seed
│       └── src/middleware/     # Validation (Zod), error handling, rate limit
├── contracts/
│   └── payfair-vault/          # Soroban Rust smart contract (vault, 10-card policy, freeze, yield, Turbo cap)
├── packages/
│   └── shared/                 # Shared TypeScript interfaces, Zod schemas, currency/card constants
├── docs/                       # Architecture diagrams, specs, pitch & demo script
└── README.md                   # Setup, architecture, live vs. pseudo matrix, Zura tool credits
```

### 4.2 Technology Choices
*(Marked `[User Decided]` vs. `[Our Call]` for clarity)*
- **Form factor:** Responsive web app (mobile-friendly, no native Android build in 2 weeks) — `[User Decided]`
- **Blockchain:** Stellar Testnet (Soroban smart contract + `@stellar/stellar-sdk` + Friendbot + optional Freighter) — `[User Decided]`
- **Card issuing layer:** Realistic pseudo/sandbox virtual cards behind a pluggable `CardIssuerProvider` interface (ready for Sudo Africa / Maplerad / Stripe Issuing later) — `[User Decided]`
- **Media/asset layer:** Clean organized asset module with pluggable `StorageProvider` supporting **Cloudinary** and **Cloudflare R2** (plus zero-config local fallback) — `[User Decided]`
- **Frontend stack:** Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4, Lucide icons, Framer Motion for crisp card flip/freeze/sweep motion — `[Our Call]`
- **Backend stack:** Node.js + Express + TypeScript + Zod + Prisma ORM (SQLite by default for zero-friction local/demo boot, Postgres-compatible schema for cloud deployment) — `[Our Call]`
- **AI Agent Provider:** Pluggable `AIProvider` supporting **Gemini API** (or OpenAI-compatible endpoint) for live natural-language reasoning, task parsing (e.g., parsing pasted JAMB candidate lists & natural-language payment rules), and subscription risk analysis — with a built-in deterministic reasoning engine fallback so the live demo never crashes if API quota runs out — `[Our Call]`
- **Display Currency:** Dual display showing **NGN (₦)** primary view with live **XLM / USDC (Testnet)** settlement equivalents so both Nigerian judges (Zura Hack) and global Stellar judges immediately relate — `[Our Call]`

### 4.3 Core Domain Model
- **Account / Vault:** `id`, `displayName`, `stellarPublicKey`, `walletMode` (`DEMO_FRIENDBOT` | `FREIGHTER`), `mainBalanceNgn`, `mainBalanceXlm`, `yieldBalanceNgn`, `yieldBalanceXlm`, `yieldApy` (e.g., `14.5`), `autonomyMode` (`ASK_FIRST` | `TURBO`), `turboPolicy` (caps, allowed tags, signedAt, agreementHash, stellarTxHash, killSwitchActive).
- **VirtualSubCard (max 10 per account, enforced in API + Soroban contract):** `id`, `slotIndex` (`1..10`), `label`, `category` (`SUBSCRIPTION` | `BILL` | `PAYROLL` | `BATCH`), `linkedService` (e.g. `Spotify`, `X`, `TikTok`, `Instagram`, `Airtel WiFi`), `maskedPan`, `last4`, `expiry`, `cvv`, `monthlyBudget`, `allocatedBalance`, `spentThisMonth`, `status` (`ACTIVE` | `AT_RISK` | `FROZEN`), `idleDays`, `nextBillingDate`, `inactivityThresholdDays`, `autoSweepEnabled`.
- **ActivitySignal:** `cardId`, `serviceName`, `lastActiveAt`, `daysInactive`, `sessionsLast30d`, `source` (`CONNECTED_MOCK` | `WEBHOOK`).
- **AgentTask:** `id`, `title`, `tag` (e.g. `Monthly Salary`, `Bills`, `JAMB Batch`), `taskType` (`RECURRING_BILL` | `PEOPLE_PAYOUT` | `BATCH_REGISTRATION`), `linkedCardId`, `schedule` (`MONTHLY_1ST`, `MONTHLY_28TH`, `ONE_TIME`, `MANUAL`), `recipients` (JSON array: name, identifier/accountOrPhone, stellarAddress, amount, metadata), `totalAmount`, `status` (`ACTIVE` | `PAUSED` | `COMPLETED` | `DELETED`).
- **AgentProposal & AuditLog:** `id`, `actionType` (`FREEZE_CARD` | `SWEEP_TO_YIELD` | `RUN_TASK` | `BLOCK_CHARGE`), `cardId`/`taskId`, `amount`, `reasoning`, `status` (`PENDING_APPROVAL` | `AUTO_EXECUTED` | `APPROVED` | `REJECTED`), `stellarTxHash`, `createdAt`.

### 4.4 Key User Flows (Optimized for Both Live Use & 2-Minute Demo)
1. **Zero-Friction Start (5 seconds):**
   - Landing page explains PayFair in 1 glance → **"Launch Demo Vault (Instant Stellar Testnet)"** (provisions/loads a Friendbot-funded Stellar Testnet vault pre-loaded with realistic Nigerian starter data: 5 active sub-cards like Spotify, X Premium, TikTok, Airtel WiFi, and Monthly Payroll, leaving 5 open card slots up to the 10-card limit) OR **"Connect Freighter Wallet"**.
2. **Virtual Sub-Card Studio (Up to 10 Cards):**
   - Visual fan/grid of tactile virtual sub-cards (`5 / 10 cards used`).
   - Create a new sub-card (pick service/tag, set monthly budget & inactivity threshold), reveal pseudo card details, fund from Main Vault, freeze/unfreeze manually, or click **"Simulate Charge"** to verify that active cards approve within cap and frozen cards decline immediately.
3. **AI Subscription Guard → Freeze → Auto-Sweep to Yield (Signature Loop):**
   - In the **Connected Activity Panel**, a judge sees connected services (`Spotify: 24 days inactive, ₦2,500 renews in 2 days!`, `Instagram: 19 days inactive`, `Airtel WiFi: active daily`) and can drag inactivity sliders to test any scenario live.
   - Click **"Run AI Agent Scan"**:
     - The AI agent inspects every active sub-card's activity, billing date, and idle balance.
     - **In Ask-First Mode:** Creates a high-priority proposal card: *"You haven't used Spotify in 24 days. Freeze card •••• 4821 before ₦2,500 renews in 2 days and sweep ₦12,500 idle budget to Yield Vault (+14.5% APY)?"* User clicks **Approve** → card visibly freezes, idle balance sweeps into Yield Vault, and a real **Stellar Testnet tx hash** appears with a Stellar Expert link!
     - **In Turbo Autonomous Mode:** Executes automatically within signed caps, shows a live toast notification, and writes to the on-chain audit log.
4. **Tagged Tasks & Batch Execution (`JAMB Batch`, `Monthly Salary`, `Airtel WiFi`):**
   - **JAMB Batch Creator:** Paste a messy list (or load a sample list of 5 students with names, phone numbers, and JAMB e-PIN fees) → AI parses & validates every row → creates a tagged `JAMB Batch` task → executes as **1 atomic Stellar multi-operation batch transaction** → outputs downloadable/viewable candidate receipts.
   - **Recurring Bills & Salaries:** Create/edit/pause/delete tagged tasks (`Airtel WiFi`, `Monthly Salary` with account numbers/addresses), trigger **"Run Due Tasks Now"** to demo execution in either Ask-First or Turbo Mode.
5. **Turbo Autonomy Agreement & Emergency Kill Switch:**
   - Toggling **Ask-First → Turbo Autonomous** opens a formal **Autonomy Agreement Modal** showing explicit spending caps, allowed tags, and risk disclosure ("viewer discretion / autonomous execution").
   - User types their signature / confirms → SHA-256 hash of the agreement is written to Stellar Testnet (and Soroban vault policy) → Turbo Mode activates, with a prominent red **Kill Switch** always visible in the header to revoke autonomy instantly.

### 4.5 Transparency Matrix (Honest & Clear for Judges)
- **100% Live & Working:** Stellar Testnet account funding (Friendbot), Freighter wallet connect, Stellar Testnet vault/yield/batch atomic transactions, Soroban smart contract policy & tests, virtual card policy engine (10-card cap, freeze, spend cap, decline logic), Yield Vault compounding calculations, real AI agent reasoning & list parsing, Approval Queue, Signed Turbo Agreement & Kill Switch, full CRUD for cards & tagged tasks.
- **Pseudo / Sandbox-Simulated (Clearly Labeled):** Visual Visa/Mastercard card issuance (backed by `SandboxCardIssuerProvider`, structured for Sudo Africa/Maplerad/Stripe Issuing), phone/social app usage telemetry (backed by interactive Activity Simulator + webhook-ready API), and JAMB registration confirmation receipts (backed by atomic Stellar payout + simulated JAMB e-PIN receipt generator).

---

## 5. What's Left to the Builder

- Exact visual design system tokens, card gradients/textures, and responsive breakpoints (aiming for a crisp dark neo-fintech cockpit that pops on a 2-minute X video and targets Zura's *Best design* award).
- Exact Prisma schema migrations, seed fixture values, and automated backend + Soroban contract tests.
- Exact Soroban CLI / Rust toolchain verification and deployment automation scripts (with seamless runtime fallback to Stellar Native Rails if Soroban Testnet RPC throttles).
- Exact deployment configuration (Vercel/Netlify for `apps/web`, Render/Railway/Fly for `apps/api`, and env template for Cloudinary / Cloudflare R2 + Gemini/OpenAI API keys).
