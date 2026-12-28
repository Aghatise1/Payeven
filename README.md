# PayEven — Stellar Full Orbit Edition

PayEven helps freelance producers track a client payment, revise crew payouts with Bob and see what remains after each confirmed Stellar Testnet transfer.

---

## The Problem

When a client pays a freelance producer for a shoot, the money lands in one account—and immediately the questions start: *Who is owed what? What changed when the editor's rate went up? Who actually got paid, and what is left for the project?* Spreadsheets go stale, chat messages get lost, and accidental over-commitments happen when multiple projects share one wallet.

## Who It Is For

**Freelance producers and small creative teams** managing shoot budgets, client invoices, and crew payouts from a shared project account on Stellar Testnet.

---

## Try the Wedding Shoot demo

Open [/demo](http://localhost:3000/demo) after local setup, or choose **Try the crew payout demo** on the homepage. No sign-in is required. The example uses fixed figures and never submits a transaction.

1. A 1,000 XLM client payment covers three crew members at 50 XLM each. The draft totals 150 XLM.
2. Change Chris to 75 XLM. The total becomes 175 XLM, leaving 825 XLM before fees.
3. Set aside 200 XLM and check that 625 XLM remains before fees. This is a budget entry. The money stays in the original account.

The network fee is shown separately in the demo. In a real draft, Bob subtracts the estimated fee too. For example, a 0.00003 XLM fee leaves 824.99997 XLM before savings.

## Test the actual workflow

Use a disposable account and Stellar Testnet only. Test XLM has no monetary value.

1. Sign up, set a PIN and open **Wallet**. Select **Freighter** and connect a funded Freighter Testnet account. For this walkthrough, use an account you can sign with in Freighter.
2. In **Projects**, create Wedding Shoot. Add Alex, Sam and Chris with three different funded Testnet addresses. Verify each address yourself and confirm it.
3. Generate a 1,000 XLM invoice. From a separate test account, send the exact amount to the invoice address with the displayed reference as a text memo. Select **Check Testnet payment** and wait for the invoice to show as paid.
4. Open **Ask Bob**. In the same saved conversation, ask Bob these questions in order.

   - “Draft 50 XLM each for Alex, Sam and Chris. Do not send.”
   - “Actually change Chris to 75.”
   - “How much will I have left?”

5. Check draft v2 and the fee. Choose **Approve review**. In **Projects**, review the three destinations again and sign with the matching Freighter Testnet account. If the status is pending, reconcile it before considering another attempt.
6. Check **Activity**, the explorer receipt and wallet balances. Reload and confirm the invoice and payout appear once each.

### Draft by public address

In a saved Bob chat, replace the placeholders with distinct Stellar Testnet public addresses and use your project’s exact name.

- Different amounts — `Send 5 XLM to <address A> and 8 XLM to <address B> for Wedding Shoot`
- Equal amounts — `Send 5 XLM each to <address A> and <address B>`

Use **Ask first** with **Freighter** for these examples. For a single direct transfer, paste the recipient's public address in a saved chat and say "Send 20 XLM" within ten minutes. Review the full address and amount before signing. Never paste a secret key. For crew payouts, include the project name.

### Two wallets, separate balances

**Wallet** shows total, available and reserved XLM for the selected account. Issued assets appear separately by code and issuer. Test tokens have no cash value. Changing this view does not change the payment source in Bob.

- **Freighter** signs project payouts. Bob can prepare drafts and you control the final signature.
- **PayEven wallet** is a separate local Testnet account. The API stores its encrypted key and keeps the encryption key on the same computer. Use disposable test funds only. This wallet is disabled in production.
- **Ask first** lets you choose the source for direct transfers. The PayEven wallet requires review and PIN confirmation in this mode.
- **Turbo** uses only the PayEven wallet. Enter the app PIN once in the payment mode panel. A complete command such as `Send 10 XLM to <public address>` in a saved main Bob chat can then spend up to the available balance after fees without a second prompt. Do not use this command for a preview. Select **Ask first** to stop. Session locks still apply.
- **PIN recovery** requires a verified email, an API-side `AUTH_EMAIL_CODE_SECRET` of at least 32 characters and working Resend delivery (`RESEND_API_KEY` and authorised sender). Changing the PIN stops Turbo and signs out all sessions.

### Swap Testnet XLM and USDC

Type `Swap 10 XLM to USDC` or `Swap 5 USDC to XLM` in a saved Bob chat, then select the source. Bob interprets USD in a swap request as Testnet USDC. No fiat conversion occurs.

- **Freighter** always requires review and a matching Testnet signature, including when Turbo is enabled. Signing submits the swap.
- **PayEven / Ask first** shows a quote and requires PIN confirmation.
- **PayEven / Turbo** submits when you choose **PayEven Turbo - swap now**. The server builds a fresh quote for your own account. It does not accept a client-supplied transaction or destination.
- Both accounts need an authorised USDC trustline to `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`. On PayEven, **Enable USDC only** requires the app PIN, adds a reserve requirement and incurs a network fee. Reopen Swap after confirmation. On Freighter, add the trustline in the extension.

The strict-send path returns to the same account. Transactions expire after 60 seconds, with 0.5% tolerance and a 0.001 XLM fee ceiling. Testnet rates are experimental. If confirmation is unknown, check the transaction hash before trying again.

## Why Stellar

- **Low-cost, fast native settlement:** PayEven calculates XLM amounts and fee estimates in integer stroops (`1 XLM = 10,000,000 stroops`), making multi-person crew payouts practical without high gas costs.
- **Classic atomic multi-operation transactions:** PayEven builds a single classic Stellar Testnet transaction containing one native `XLM` payment operation per confirmed crew member, so either all crew members are paid together or none are.
- **Verifiable invoice & payout reconciliation:** Unique non-personal text memos (`PE-INV-...`) match incoming client transfers to the right project, and outgoing payouts are confirmed only after verifying every individual payment operation on Horizon.

---

## User Approval & Security Boundaries

- **Project payouts require approval.** The local Turbo exception above covers individual XLM sends and explicitly selected PayEven swaps.
- **Internal project allocations are accounting records, not on-chain escrow.** Funds remain in your primary Stellar Testnet account until you explicitly review and sign a transaction in Freighter.
- **Project recipient confirmation:** Adding a Stellar address validates Ed25519 format only. New recipients default to `unconfirmed` and block approval until explicitly confirmed. Changing an address revokes confirmation and invalidates prior draft approvals.
- **Server-trusted reserve checks:** Spendable balance is computed server-side in integer stroops using Horizon account data (base reserve, subentries, sponsorship adjustments, selling liabilities, and pending reservations across all projects). Client balance overrides are rejected.
- **Atomic version-checked approvals:** Edits and approvals require `expectedVersion` and atomic conditional SQL updates. Stale, cancelled, or concurrent duplicate approvals return HTTP `409`.
- **Optional Temporary Chat:** Toggling **Temporary chat** prevents saving messages, project context, or personalisation preferences.

---

## Setup From a Clean Copy

### Prerequisites
- Node.js 20+ (tested on Node.js 26)
- npm 10+
- Optional: Freighter browser extension switched to **Stellar Testnet** for live Testnet signing

### Install, Build & Test

```bash
npm install
npm run build -w @payfair/shared
npm run test -w @payfair/api
node --import tsx --test apps/web/src/lib/*.test.ts
npm run typecheck
npm run build
```

### Run Locally (Isolated SQLite Database)

Create a local environment (no production secrets or external API keys required):

```bash
# Terminal 1 — API (default port 4000, local SQLite in apps/api/data/payfair.db)
npm run dev -w @payfair/api

# Terminal 2 — Web (default port 3000)
NEXT_PUBLIC_API_URL=http://localhost:4000 npm run dev -w @payfair/web
```

Open `http://localhost:3000/demo` for the no-login read-only preview, or `http://localhost:3000/signup` to create a disposable local account.

---

## Test coverage and limits

- The local suites cover PIN recovery, wallet sessions, fee bounds, duplicate protection, project budgets and receipt matching. Mocked network responses do not demonstrate live settlement. Verify a project payout separately before claiming end-to-end completion.
- **Database engine in tests:** Additive schema migrations maintain PostgreSQL compatibility (`ADD COLUMN IF NOT EXISTS`), while local automated tests run against isolated SQLite databases.
- **Deferred scope:** Autonomous savings transfers, multi-chain execution, voice input, fiat on-ramps, and multisig are intentionally excluded or hidden in this edition.

---

## Before / During Stellar Full Orbit Changelog

- **Before Full Orbit (pre-existing PayEven base at `487ee21`):** Next.js 15 / React 19 / Express / TypeScript monorepo, local auth + 4-digit PIN gate, Bob chat interface, NGN bill/card/budget prototypes, and earlier integrations for other networks.
- **Built during Stellar Full Orbit (`codex/stellar-full-orbit-edition`):**
  - Integer-stroop Stellar financial engine (`stellarFinanceEngine.ts`) with base reserve, subentries, sponsorship adjustments, selling liabilities, and fee bounds.
  - Project data model, collaborator confirmation & address-change invalidation, versioned payout drafts, and atomic concurrency controls (`projectFinanceService.ts`, `projectFinanceRoutes.ts`).
  - Pending conversational disambiguation, strict cross-conversation draft isolation, negation/hypothetical safety, and visible Temporary Chat (`bobProjectIntent.ts`, `AiChatWorkspace.tsx`).
  - Classic single-payment & atomic multi-recipient Stellar Testnet XDR preparation, Freighter signing integration, Horizon operation-level verification, and `PE-INV-...` client invoice reconciliation (`projectSettlementService.ts`, `ProjectsWorkspace.tsx`, `StellarActivityPanel.tsx`).
  - Dashboard with Stellar Testnet holdings and separate simulated naira funds, Bills & Airtime, Ask Bob, Projects, Wallet, Activity and Settings, mobile full-screen payout review, and isolated read-only `/demo`.

---

## Credits & Attribution

- Built with Next.js, React, TypeScript, Express, Tailwind CSS, `@stellar/stellar-sdk`, and `@stellar/freighter-api`.
- Geist, Geist Mono and Outfit are bundled with their SIL Open Font Licences in `apps/web/public/fonts`.
- Development assistance included Antigravity and OpenAI Codex.
