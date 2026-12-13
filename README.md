# PayEven

[Open PayEven](https://payeven-testnet.vercel.app/) · [View a confirmed Devnet transfer](https://explorer.solana.com/tx/623zWBcdewW8Zxg3k14nR8UeLiYT18spsikk3Evy2e5b2DFMRD39UyFscQ7zos47Cz5kuewU47Z3xVu598o5m9rk?cluster=devnet) · [Price data by CoinGecko](https://www.coingecko.com/)

PayEven helps people manage everyday bills, subscriptions and budgets with Bob, a conversational financial assistant. Ask Bob about upcoming expenses, draft a recurring bill or prepare a payment for review.

## What you can do

- **Plan spending.** Review upcoming bills, organise subscriptions and check available funds against a budget.
- **Explore a purchase.** Compare market prices and try a purchase with simulated balances. These entries stay separate from blockchain transfers.
- **Test a transfer.** Use Stellar Testnet or review a SOL payment in Phantom on Solana Devnet. Neither flow settles a real merchant bill.

## Solana bill checkout with CoinGecko

For a $17 music subscription, Bob opens a payment review with the dollar amount filled in. PayEven uses CoinGecko's SOL/USD price to calculate the amount to send. You choose the recipient and approve in Phantom. PayEven verifies the transfer before showing a receipt.

**Development history for Long Tail (Consumer Apps).** The original PayEven project for Zura included Bob, budgeting, scheduled bills, simulated purchases, price lookups and Stellar support. The separate CoinGecko-powered Solana checkout began on 12 December 2026 ([checkout](https://github.com/Aghatise1/Payeven/commit/0bd3632), [in-app integration](https://github.com/Aghatise1/Payeven/commit/55eeda9)). The same payment window serves chat, wallet and individual bills.

### Try it

1. Sign up or log in, set or unlock your PIN and open AI Chat. Ask **Pay my $17 bill with Solana** and select **Review SOL payment**. Alternatively use Wallet → Send → Phantom or **Pay with SOL** on a single-recipient bill.
2. Enter a different Solana address you control as the recipient. Select **Get SOL quote**. Inspect the rate and SOL amount without signing anything.
3. To complete a test, use the Phantom browser extension in **Solana Devnet** mode with [test SOL](https://faucet.solana.com/) for the amount plus fees. Check the destination and amount in Phantom before approving. Never enter recovery words in PayEven.
4. Open the receipt in Solana Explorer on Devnet. A test payment leaves the bill scheduled. Bob's simulated portfolio is separate from Phantom.

| Payment details | Quote preview |
| --- | --- |
| ![Enter a sample USD amount and recipient](docs/solana/checkout.png) | ![Review a SOL quote before signing](docs/solana/quote.png) |

These earlier screenshots show a different quote from the [verified transfer](https://explorer.solana.com/tx/623zWBcdewW8Zxg3k14nR8UeLiYT18spsikk3Evy2e5b2DFMRD39UyFscQ7zos47Cz5kuewU47Z3xVu598o5m9rk?cluster=devnet). That transfer sent **0.518582541 SOL**, with a separate **0.00008 SOL** fee, in slot **532269836**.

## How CoinGecko API is used

The Express API resolves Solana through CoinGecko and supplies its USD price and fetch time to [the quote route](apps/web/src/app/api/solana-checkout/quote/route.ts). The route accepts only positive SOL prices attributed to CoinGecko. If pricing fails, checkout stops. The [checkout logic](apps/web/src/lib/solanaCheckout.ts) divides the bill in USD by USD per SOL, converts to integer lamports and rejects expired quotes two minutes after the price timestamp. This is a market reference, not an exchange order.

## How Solana is used

Phantom signs a native SOL transfer. PayEven checks the signed instructions and verifies the confirmed transaction via Devnet RPC against the sender, recipient and quoted lamports. The receipt separates the transfer from the network fee. No swaps, bridges or mainnet payments are involved.

## Run locally

Use Node.js 24 or newer with npm. Run from the repository root. The historical workspace names still use `@payfair`.

```sh
git clone https://github.com/Aghatise1/Payeven.git
cd Payeven
npm ci
cp .env.example apps/api/.env
npm run build -w @payfair/shared
npm run dev
```

On Windows PowerShell use `Copy-Item .env.example apps/api/.env` for the copy step. Keep any existing local secrets. Open http://localhost:3000 with the API running on port 4000. Use a new local account. Local SQLite works without Supabase, Google login or an email provider.

- **Pricing:** Set `COINGECKO_PRO_API_KEY` for Analyst access or `COINGECKO_DEMO_API_KEY` for a Demo key in `apps/api/.env`. Restart the API. Anonymous requests can be rate limited. Never put a key in the browser, a public variable or Git.
- **Check pricing:** Open http://localhost:3000/api/solana-checkout/quote and look for `priceUsd` and `fetchedAt`. A 503 means to check API availability, credentials and rate limits. Refresh expired quotes before signing.
- **Hosting:** The Next.js app on Vercel uses `NEXT_PUBLIC_API_URL` for the Express service on Render. For local overrides put that URL in `apps/web/.env.local`. See [Render configuration](render.yaml) and [environment template](.env.example).
- **Persistent storage:** For PostgreSQL use a private TLS connection in `PAYEVEN_DATABASE_URL` and set `PAYEVEN_DATABASE_REQUIRED=true`. On a new empty database initialise the private schema with `PAYEVEN_DATABASE_MANAGE_SCHEMA=true` using a provisioning role. For normal operation use a restricted runtime role with schema access and data permissions and set schema management to false. Keep production credentials separate from local testing.

## Verify

```sh
npm run build
npm test
node --import tsx --test apps/web/src/lib/solanaCheckout.test.ts
```

Automated tests cover quote calculations, transfer matching and wallet instruction checks. Signing in Phantom is a separate manual test.

Built with Next.js, TypeScript, Express, SQLite/PostgreSQL and Solana web3.js. AI tools assisted development and testing. Demo narration was produced with ElevenLabs.
