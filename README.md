# PayEven — Stellar Full Orbit Edition

A client pays once for a shoot. Four people need paying, and the editor's fee just changed. **PayEven lets the producer tell Bob who gets what, check the total and pay the crew in one Stellar Testnet transaction.** Each recipient can check their own payment against the same transaction hash.

## Judge walkthrough

**Open the [42 XLM receipt](https://stellar.expert/explorer/testnet/tx/d174a48ea0c1178bc5fbc636abfa9b3dc72afc289c179a1e61d089df54c5b7ca).** In the browser we cancelled a 40 XLM review, revised the editor's fee and approved 10, 10, 10 and 12 XLM. These were new accounts, so the [four operations](https://horizon-testnet.stellar.org/transactions/d174a48ea0c1178bc5fbc636abfa9b3dc72afc289c179a1e61d089df54c5b7ca/operations) say `create_account`. Each starting balance is the amount received.

**Verify settlement independently.** From the repository root with Node 20+ and internet access, run the [read-only check](docs/verify-stellar-demo.mjs). No wallet, account or package installation required.

```bash
node docs/verify-stellar-demo.mjs
```

Expect `PASS | Stellar Testnet | 4 accounts | 42 XLM | fee 0.00004 XLM | ledger 6495976`. The check compares the hash, sender, fee, ledger and all four ordered destinations and amounts with Testnet Horizon. Missing data leaves the receipt unverified. The ledger shows settlement. The cancelled review and PIN approval are app interactions.

- **Repeat the payout.** Follow [local setup](#setup-from-a-clean-copy) and the [direct payout walkthrough](#direct-payout-walkthrough). Use the development API for this walkthrough. The hosted Testnet configuration has not been verified on a public deployment.
- **Explore a budget without signing in.** After setup, try the [Wedding Shoot simulation](#try-the-wedding-shoot-demo). This separate three-person example moves no funds.

## Verified Stellar Testnet receipts

We used disposable wallets, free Testnet funds and a local API with isolated databases. We checked the payout amounts, source and destinations against Horizon. The first row is the browser rehearsal. The other rows came from separate API tests.

| Mode | Recipient amounts in order | Total | Fee in XLM | Ledger |
| --- | --- | ---: | ---: | ---: |
| [Browser walkthrough](https://horizon-testnet.stellar.org/transactions/d174a48ea0c1178bc5fbc636abfa9b3dc72afc289c179a1e61d089df54c5b7ca/operations) | 10, 10, 10, 12 XLM | 42 XLM | 0.00004 | 6495976 |
| [Ten recipients](https://horizon-testnet.stellar.org/transactions/52a4a0806433872124ead40a584a517c1920e99ad45c94117d0b254f4a37296f/operations) | 10 XLM each | 100 XLM | 0.0001 | 6495878 |
| [Turbo USDC](https://horizon-testnet.stellar.org/transactions/7e597a920aae1132398e96b1148710bf5793fce0b529af97208e337ebda4532e/operations) | 0.01 and 0.02 test USDC | 0.03 test USDC | 0.00002 | 6495883 |
| [Ask First operations](https://horizon-testnet.stellar.org/transactions/c2a3b5445d34ba93ac290cae6d39f85a35ad1f743e6dcdc481ba57cc3d81aebf/operations) | 10, 10, 10, 12 XLM | 42 XLM | 0.00004 | 6495635 |
| [Turbo operations](https://horizon-testnet.stellar.org/transactions/50150a849cf5a22204686dba4c99cb582c856e84313490042a24ea3e7ee195c1/operations) | 10, 10, 10 XLM | 30 XLM | 0.00003 | 6495637 |

**Ask First in the API test** funded four new accounts using four account creation operations. [View transaction](https://stellar.expert/explorer/testnet/tx/c2a3b5445d34ba93ac290cae6d39f85a35ad1f743e6dcdc481ba57cc3d81aebf)
`c2a3b5445d34ba93ac290cae6d39f85a35ad1f743e6dcdc481ba57cc3d81aebf`

**Turbo in the XLM API test** paid the first three of those accounts in a separate transaction. The fourth received nothing in this batch. [View transaction](https://stellar.expert/explorer/testnet/tx/50150a849cf5a22204686dba4c99cb582c856e84313490042a24ea3e7ee195c1)
`50150a849cf5a22204686dba4c99cb582c856e84313490042a24ea3e7ee195c1`

The ledger proves settlement. The mode names come from the local runs. In the browser walkthrough we cancelled a 40 XLM review, submitted a revised 42 XLM batch with PIN approval, reloaded the four recipient rows and checked the updated balance. The USDC test used the configured Testnet issuer and two recipients with trustlines. A [5 XLM swap](https://horizon-testnet.stellar.org/transactions/77c281166ab7769b2bb760ac0d08f0f48458607fca594eb3dd64a9dcf946dc13/operations) supplied the test USDC.

Hosted operation and a complete Freighter project settlement remain unverified. Cards and bills use demo data.

## Direct payout walkthrough

1. Create a disposable account at [signup](http://localhost:3000/signup), choose **Skip for now** if prompted for a passkey, set an app PIN and open **Wallet > PayEven wallet**. Choose **Create wallet**, then **Get test XLM from Friendbot**. Wait for a spendable balance.
2. Open a saved **Ask Bob** chat with the main Bob. In the payment mode menu, choose **Ask first** and **PayEven wallet**. Leave Turbo off.
3. Use four distinct disposable Testnet public G addresses. Never paste a secret key. If you need recipients, run this once from the repository root after installation. It prints two prompts using the same four new addresses. It discards the keys, so the free test tokens cannot be recovered. Use only on Testnet.

```bash
node -e "const {Keypair}=require('@stellar/stellar-sdk'); const [a,b,c,d]=Array.from({length:4},()=>Keypair.random().publicKey()); console.log('Send 10 XLM each to '+a+', '+b+', '+c+' and '+d); console.log('Send 10 XLM to '+a+', 10 XLM to '+b+', 10 XLM to '+c+' and 12 XLM to '+d)"
```

Paste only the first line into Bob. It follows this pattern.

```text
Send 10 XLM each to A, B, C and D
```

4. Check the four recipients, 40 XLM total and maximum fee. Select **Cancel**. No payment is submitted. Send a revised instruction in the same chat.

```text
Send 10 XLM to A, 10 XLM to B, 10 XLM to C and 12 XLM to D
```

5. Check that only D changed and the total is 42 XLM. To execute on Testnet, enter the app PIN and choose **Confirm and send**. If the result is pending, check the hash before taking any further action.
6. Open **Wallet > Recent PayEven activity**. Compare all four recipients with the linked Testnet operations. New accounts may show account creation instead of payment. Reload the saved chat and check the same four rows and hash. Each run has its own hash. The script above verifies only the original rehearsal.
7. **Optional separate test.** Turbo can spend the available PayEven balance immediately. Enable it only on a disposable Testnet wallet. With the same four public addresses, type `Send 10 XLM each to the first 3 addresses: A, B, C, D`. Expect three operations totalling 30 XLM. Return to **Ask first** afterwards.

## Pay a wedding team with Turbo

Use a disposable **PayEven wallet** on Stellar Testnet. In a saved chat with the main Bob, enable Turbo with your app PIN. Replace each placeholder with a different full public Testnet address. **These instructions authorise payments.** Use a distinct project name for each batch.

```text
Create project Wedding Day. Pay now: Videographer 10 XLM [A], Caterer 10 XLM [B], Decorator 10 XLM [C], DJ 10 XLM [D]
```

```text
Create project Wedding Extras. Pay in 30 minutes: Videographer 2 XLM [A], Caterer 2 XLM [B], Decorator 2 XLM [C], DJ 2 XLM [D]
```

- Use the explicit format above with 2–20 distinct roles and addresses, one asset (XLM or Testnet USDC) and either **now** or **in 1–1440 minutes**. USDC requires sufficient balance and compatible trustlines. Each instruction must fit 1,600 characters.
- **Projects** shows the exact recipient list, status, due time and transaction link. To change a scheduled batch, cancel it before processing and send the corrected command. The original command does not update if a contact changes.
- Keep the API running. The scheduler checks every ten seconds. Closing the chat or locking the screen still permits an already scheduled payout. Signing out, session expiry or stopping Turbo revokes it. The schedule sets no money aside. The API checks available funds and fees when due and skips instructions more than five minutes late.
- If a payment is pending, check the original transaction. Do not send another batch. The dashboard can show an in-app status update. There is no background phone or email alert.
- This workflow pays from the PayEven wallet directly. It does not debit a Freighter invoice allocation or sign with an external wallet.

### Testnet evidence for scheduled payouts

| Local run | What we checked |
| --- | --- |
| [Immediate](https://horizon-testnet.stellar.org/transactions/d5c7a056fe6500f5be31b7551c37b920a6de3581a08155b38577318d91cd876a/operations) | Four payments of 10 XLM each. |
| [30-minute instruction](https://horizon-testnet.stellar.org/transactions/fd83ac7a99a20141e6fe2b834cabb33faa592e18e3b9dc7b7eb0c13c010dda3b/operations) | Advanced the test clock to the deadline. Two workers checked the same job. Four payments of 2 XLM each in one transaction. |
| [One-minute timer](https://horizon-testnet.stellar.org/transactions/31e6bf7dda55f2cfca5b5326ada20164b391069cfcada329a9514c3715a74a9d/operations) | Entered in Chrome and closed the browser. Due 09:36:20 UTC on 29 December 2026. Four payments of 1 XLM each confirmed at 09:36:31 UTC. |

Horizon verifies amounts, destinations and settlement. Timing instructions and the browser close were observed in local testing.

## Try the Wedding Shoot demo

Open [/demo](http://localhost:3000/demo) after local setup, or choose **Try the crew payout demo** on the homepage. No sign-in is required. The example uses fixed figures and never submits a transaction.

1. A 1,000 XLM client payment covers three crew members at 50 XLM each. The draft totals 150 XLM.
2. Change Chris to 75 XLM. The total becomes 175 XLM, leaving 825 XLM before fees.
3. Set aside 200 XLM and check that 625 XLM remains before fees. This is a budget entry. The money stays in the original account.

The network fee is shown separately in the demo. In a real draft, Bob subtracts the estimated fee too. For example, a 0.00003 XLM fee leaves 824.99997 XLM before savings.

## Separate project workflow with Freighter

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
- **PayEven wallet** is a separate server-managed Testnet account. The API encrypts its signing key in the database. Local development uses a key file on the API machine. Hosted Testnet access is [off by default](#hosted-testnet-configuration). Use disposable test funds only.
- **Ask first** lets you choose the source for direct transfers. The PayEven wallet requires review and PIN confirmation in this mode.
- **Turbo** uses only the PayEven wallet. Enter the app PIN once in the payment mode panel. A complete command such as `Send 10 XLM to <public address>` in a saved main Bob chat can then spend up to the available balance after fees without a second prompt. Do not use this command for a preview. Select **Ask first** to stop. Session locks still apply.
- **PIN recovery** requires a verified email, an API-side `AUTH_EMAIL_CODE_SECRET` of at least 32 characters and working Resend delivery (`RESEND_API_KEY` and authorised sender). Changing the PIN stops Turbo and signs out all sessions.

### Swap Testnet XLM and USDC

Type `Swap 10 XLM to USDC` or `Swap 5 USDC to XLM` in a saved Bob chat. Ask first prepares a quote using the selected wallet. Turbo immediately executes a complete typed swap command from the PayEven wallet. Switching wallets on the quote remembers that preference for this mode in the current tab. Only Ask first interprets USD as Testnet USDC. Turbo requires both exact token names. No fiat conversion occurs.

- **Freighter** always requires review and a matching Testnet signature, including when Turbo is enabled. Signing submits the swap.
- **PayEven / Ask first** shows a quote and requires PIN confirmation.
- **PayEven / Turbo** submits the typed command without another confirmation or PIN. The server builds a fresh quote for your own account. It does not accept a client-supplied transaction or destination.
- Both accounts need an authorised USDC trustline to `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`. On PayEven, **Enable USDC only** requires the app PIN, adds a reserve requirement and incurs a network fee. Repeat the command after setup. Setup alone never executes a swap. On Freighter, add the trustline in the extension.

The strict-send path returns to the same account. Transactions expire after 60 seconds, with 0.5% tolerance and a 0.001 XLM fee ceiling. Testnet rates are experimental. If confirmation is unknown, check the transaction hash before trying again.

## Why Stellar

- **Low-cost, fast native settlement:** PayEven calculates XLM amounts and fee estimates in integer stroops (`1 XLM = 10,000,000 stroops`), making multi-person crew payouts practical without high gas costs.
- **Classic atomic multi-operation transactions:** PayEven builds a single classic Stellar Testnet transaction containing one native `XLM` payment operation per confirmed crew member, so either all crew members are paid together or none are.
- **Verifiable invoice & payout reconciliation:** Unique non-personal text memos (`PE-INV-...`) match incoming client transfers to the right project, and outgoing payouts are confirmed only after verifying every individual payment operation on Horizon.

---

## User Approval & Security Boundaries

- **Manual project drafts require Freighter approval.** Turbo uses the separate PayEven wallet for direct batches, swaps and explicitly authorised project payments.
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

Use the Stellar edition source tree containing the batch changes. The previously published backup may lack these changes.

```bash
npm ci
npm run build -w @payfair/shared
npm run test -w @payfair/api
node --import tsx --test apps/web/src/lib/*.test.ts
npm run typecheck
npm run build
```

### Run Locally (Isolated SQLite Database)

From the repository root, use two terminals. The commands below use Bash. In PowerShell, set `$env:NEXT_PUBLIC_API_URL="http://localhost:4000"` before running the web command without the inline variable. Internet access is required for Friendbot and Horizon.

```bash
# Terminal 1 — API (default port 4000, local SQLite in apps/api/data/payfair.db)
npm run dev -w @payfair/api

# Terminal 2 — Web (default port 3000)
NEXT_PUBLIC_API_URL=http://localhost:4000 npm run dev -w @payfair/web
```

Open `http://localhost:3000/demo` for the no-login read-only preview, or `http://localhost:3000/signup` to create a disposable local account.

---

## Hosted Testnet configuration

Local development needs none of the hosted wallet settings below. The API disables the wallet by default in production. For an isolated Testnet host, keep all settings server-side and use a separate database and secrets from any existing deployment.

1. Use production mode, a persistent PostgreSQL database via `PAYEVEN_DATABASE_URL` and `PAYEVEN_DATABASE_REQUIRED=true`. Apply the current schema before serving traffic. Keep the existing `PAYEVEN_WALLET_ENCRYPTION_KEY` for the general vault service.
2. Store **a separate random 32-byte key encoded as 64 hexadecimal characters** in the host's secret manager as `PAYEVEN_TESTNET_WALLET_KEY`. Keep the same secret across restarts and replicas. Never put it in source control, frontend variables, build output or logs.
3. Set `PAYEVEN_HOSTED_TESTNET_WALLET=true`. Leave `STELLAR_HORIZON_URL` unset or use `https://horizon-testnet.stellar.org`. Keep the web origin allowlist and API URL specific to the intended HTTPS preview.
4. With this opt-in, startup stops on an unsupported database, invalid configuration or a key mismatch with existing wallets. Restore the original secret if verification fails. Do not replace the key or discard the database. To switch the wallet off, set the flag to `false` and restart the API.
5. Before sharing a link, repeat signup, PIN setup and the four-person walkthrough on the host. Verify the same address, receipt and balance after a host restart. The server can sign using this wallet. Use free Testnet assets only.

## Test coverage and limits

- Local QA passed 150 API tests and 23 web library tests. Type checks and an isolated production build passed with dependency warnings. We installed dependencies with `npm ci` in a clean copy of the local source including the uncommitted Stellar changes.
- An isolated PGlite check exercised PostgreSQL schema creation, encrypted wallet persistence across reopen, wrong-key rejection and session controls. A managed PostgreSQL connection and public deployment still need verification.
- The local suites cover PIN recovery, wallet sessions, fee bounds, duplicate protection, project budgets and receipt matching. Mocked network responses do not demonstrate live settlement. Verify a project payout separately before claiming end-to-end completion.
- **Database engine in tests:** Additive schema migrations maintain PostgreSQL compatibility (`ADD COLUMN IF NOT EXISTS`), while local automated tests run against isolated SQLite databases.
- **Deferred scope:** Autonomous savings transfers, multi-chain execution, voice input, fiat on-ramps, and multisig are intentionally excluded or hidden in this edition.

---

## Before / During Stellar Full Orbit Changelog

- **Before Full Orbit (base on 13 December 2026 at `26196b9`):** Next.js 15 / React 19 / Express / TypeScript monorepo, local auth + 4-digit PIN gate, Bob chat interface, NGN bill/card/budget prototypes, and earlier integrations for other networks.
- **14-29 December 2026 work on `codex/stellar-full-orbit-edition` (includes local changes beyond `d4397f7`):**
  - Direct PayEven wallet batches, per-recipient settlement checks and receipt cards. The local wallet and batch parser use deterministic rules for amounts and addresses.
  - Integer-stroop Stellar financial engine (`stellarFinanceEngine.ts`) with base reserve, subentries, sponsorship adjustments, selling liabilities, and fee bounds.
  - Project data model, collaborator confirmation & address-change invalidation, versioned payout drafts, and atomic concurrency controls (`projectFinanceService.ts`, `projectFinanceRoutes.ts`).
  - Pending conversational disambiguation, strict cross-conversation draft isolation, negation/hypothetical safety, and visible Temporary Chat (`bobProjectIntent.ts`, `AiChatWorkspace.tsx`).
  - Classic single-payment & atomic multi-recipient Stellar Testnet XDR preparation, Freighter signing integration, Horizon operation-level verification, and `PE-INV-...` client invoice reconciliation (`projectSettlementService.ts`, `ProjectsWorkspace.tsx`, `StellarActivityPanel.tsx`).
  - Dashboard with native PayEven Testnet holdings and separate project budgets, Bills & Airtime, Ask Bob, Projects, Wallet, Activity and Settings, mobile full-screen payout review, and isolated read-only `/demo`.

---

## Credits & Attribution

- Built with Next.js, React, TypeScript, Express, Tailwind CSS, `@stellar/stellar-sdk`, and `@stellar/freighter-api`.
- Geist, Geist Mono and Outfit are bundled with their SIL Open Font Licences in `apps/web/public/fonts`.
- Development assistance included Antigravity and OpenAI Codex.
