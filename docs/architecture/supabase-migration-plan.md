# PayEven — Production Data, Auth, Wallet & Staging Migration Plan

## 1. Local SQLite → Supabase Postgres Mapping

| Local SQLite Table (`apps/api/src/db/database.ts`) | Target Supabase Table (`supabase/migrations/0001_payeven_core.sql`) | Key Changes |
|---|---|---|
| `users` + `sessions` | `auth.users` + `public.profiles` + `public.entitlements` | Preserve existing Oglet `/login` & `/signup` UI; add passkey setup step with **Skip for now**; grant all 3 launch features free in `entitlements`. |
| `vaults` | `public.linked_wallets` + `public.budget_categories` + `public.turbo_authorisations` | Decouples wallet creation from signup so users can sign in with **0 wallets** and explicitly choose **Create wallet** or **Link wallet (Freighter)**. |
| `sub_cards` | `public.virtual_cards` + `public.card_allowed_merchants` | First-class multi-merchant allowlist per prepaid debit card, plus explicit issuer enforcement metadata (`APP_LOCAL` vs `ISSUER_MCC` / `ISSUER_MID`). |
| `agent_tasks` | `public.bills` + `public.bill_beneficiaries` + `public.payout_schedules` + `public.payout_attempts` | Separates NGN bank rail from Stellar rail; adds unique `idempotency_key` on `payout_attempts` to prevent double execution on retry. |
| `agent_proposals` | `public.approvals` | Stores structured draft payload + Ask-First/Turbo resolution audit trail. |
| `ledger_transactions` | `public.ledger_entries` + `public.activity_events` | Separates financial ledger from real chronological user/agent activity feed. |
| *(new)* | `public.notifications`, `public.notification_preferences`, `public.bob_conversations`, `public.bob_messages` | In-app inbox, transactional email deduplication/retries, and persistent Bob history. |

---

## 2. Authentication, Passkeys & Rollback Strategy
1. **Zero-Breakage Cutover:** Keep `LocalSqliteAuthService` behind `AuthRepository` (`apps/api/src/services/authService.ts`) until Supabase project credentials (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) are supplied.
2. **Account Migration & Rollback:**
   - Export local SQLite `users` + `vaults` to a versioned JSON snapshot before cutover.
   - Provision Supabase Auth users with deterministic UUID mapping table so existing demo/beta wallets remain attached.
   - Keep `AUTH_PROVIDER=sqlite|supabase` env switch for instant rollback without data loss.
3. **Passkeys & App PIN (Owner Decisions):**
   - Recommend WebAuthn Passkey enrollment (Touch ID / Face ID / Windows Hello / Android fingerprint) immediately after signup, with an explicit **Skip for now** button and later enrollment in **Profile & Settings → Security**.
   - **Final Relying-Party Domain:** Do not enroll production passkeys until the final public domain is settled (staging passkeys bind to the Render staging hostname only).
   - **Open Owner Decision — App PIN Enforcement:** Confirm which actions should require the optional App PIN once configured (suggested default: revealing card PAN/CVV, approving payouts above a threshold, linking/withdrawing to external wallets, and enabling Turbo Mode).

---

## 3. Explicit Wallet Onboarding (Phase 2 Implementation Contract)
- **Signup behavior:** Remove automatic `createDemoVault` Stellar keypair provisioning on ordinary signup; new users start cleanly with `walletState: "NONE"` while existing users keep their already-attached wallets.
- **Two Explicit Flows:**
  1. **Create wallet:** Creates a Stellar Testnet wallet with step-driven progress (`Generating keys → Funding via Friendbot → Ready`), never a fake timed animation.
  2. **Link wallet:** Connects Freighter and verifies ownership by requesting a signed nonce challenge before saving to `linked_wallets`.
- **Transfer & Withdrawal Review:** Main wallet → linked wallet transfers display full destination address, asset, network, amount, and network fee before signing, write to `ledger_entries`, and return the receipt / Stellar Expert link.
- **Open Owner Decision — Custody & Recovery:** Confirm whether live mainnet wallets will be non-custodial (user-owned Freighter/passkey smart account) or custodial before enabling mainnet creation or withdrawals.

---

## 4. Staging, Storage & Cost Preview (No Purchases Made Yet)
| Layer | Recommended Option | Staging Baseline | Notes |
|---|---|---|---|
| **API + Cloud Scheduler Worker** | Render Web Service + Background Worker | Render assigned `*.onrender.com` URL | Independently deployable; add `/api/health` + structured request IDs. |
| **Frontend** | Render Web Service or Vercel Next.js | Keep on Render initially or split to Vercel after clean staging build | Custom domain purchase deferred until brand/public launch. |
| **Database & Auth** | Supabase Postgres (Free / Pro) | Versioned SQL in `supabase/migrations/` | Strict RLS verified with cross-account isolation tests. |
| **Object Storage** | Cloudflare R2 | Separate public (`brand-assets`) and private (`user-uploads`) buckets | Never assign public URLs to private receipts or profile uploads. |
| **Transactional Email** | Resend or Postmark | Sandbox/verified domain on staging | Requires DNS verification once custom domain is chosen. |
| **Bob LLM** | OpenAI API (`OPENAI_API_KEY`, `OPENAI_MODEL`) | Configurable server-side adapter (`apps/api/src/services/bobChat.ts`) | Redacts PAN/CVV/keys before model calls; falls back cleanly locally. |
