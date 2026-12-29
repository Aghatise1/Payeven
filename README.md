# PayEven

**The AI financial assistant for managing budgets and paying teams on Stellar.**

PayEven helps small production teams and independent businesses turn payment instructions into clear, reviewable payouts. Tell Bob who needs to be paid, check the total, correct any amounts and settle multiple recipients in a single Stellar Testnet transaction.

## Stellar Hacks: Full Orbit

**[Open the Full Orbit edition — source code, setup, walkthrough and full README](https://github.com/Aghatise1/Payeven/tree/codex/stellar-full-orbit-edition)**

The hackathon edition lives on `codex/stellar-full-orbit-edition`. The `main` branch retains earlier application code; use the Stellar branch for the submission and reproducible testing.

### What the Stellar edition demonstrates

- Conversational budgets and payment drafts with Bob.
- Reviewed, PIN-approved payments and explicitly authorized Testnet batch payouts.
- Atomic multi-recipient XLM payouts and Testnet USDC payments.
- Recipient-level receipts that can be checked independently against Stellar Horizon.

### On-chain evidence

| Testnet demonstration | Verified transaction |
| --- | --- |
| Revised four-recipient batch, 42 XLM | [Explorer receipt](https://stellar.expert/explorer/testnet/tx/d174a48ea0c1178bc5fbc636abfa9b3dc72afc289c179a1e61d089df54c5b7ca) |
| Ten recipient accounts funded, 100 XLM | [Explorer receipt](https://stellar.expert/explorer/testnet/tx/52a4a0806433872124ead40a584a517c1920e99ad45c94117d0b254f4a37296f) |
| Three existing-wallet payments, 30 XLM | [Explorer receipt](https://stellar.expert/explorer/testnet/tx/50150a849cf5a22204686dba4c99cb582c856e84313490042a24ea3e7ee195c1) |
| Two Testnet USDC payments | [Explorer receipt](https://stellar.expert/explorer/testnet/tx/7e597a920aae1132398e96b1148710bf5793fce0b529af97208e337ebda4532e) |

These transactions used disposable Testnet wallets and free test assets, with a local API. The Full Orbit README documents the test coverage, setup, approval safeguards, new work during the event and limitations, including the unverified hosted configuration.

[Read the complete Stellar edition documentation](https://github.com/Aghatise1/Payeven/blob/codex/stellar-full-orbit-edition/README.md).
