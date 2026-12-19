# Bob payment allowance

A Soroban contract for a recurring Stellar token payment authorised by the wallet
owner. Each deployed instance represents one payment allowance. Bob can propose
the schedule and a designated agent account can request a payment when the
contract allows it.

## User flow

1. The owner reviews the token, recipient, exact payment amount, total budget,
   first due time, minimum interval, expiry and agent account.
2. The owner authorises creation of the contract and funds it with the selected
   Stellar Asset Contract token.
3. The agent invokes pay with the allowance's next sequence number. The contract
   checks the immutable terms and transfers the tokens directly to the recipient.
4. The owner can revoke at any time, then withdraw unused tokens. Expiry also
   stops payments and permits owner recovery.

The sequence number prevents duplicate execution during retries. A late payment
starts the next interval from the time it actually ran, so missed periods do not
trigger several immediate debits. All amounts are integer token base units.
The payment event identifies the recipient, sequence, amount and cumulative spend.

## How to run locally

Install a Rust toolchain with native linker support and Stellar CLI 25.2 or newer. The contract pins
soroban-sdk 28.0.0.

```sh
cargo test --locked
rustup target add wasm32v1-none
stellar contract build --locked
```

The tests use the Soroban host and its registered Stellar Asset Contract, with
mock account authorisations. They exercise balance-changing token transfers,
budget enforcement, payment timing, replay protection, missing authorisation,
revocation, expiry and recovery. No network deployment or real user funds are
needed to run them.

## Integration status

This is new Full Orbit development, separate from the prior PayEven application
and its pre-existing treasury contract. The baseline Git commit is 279f5ce.
Bob chat recognises Stellar recurring-payment requests, and the dashboard and wallet open an allowance review and management dialog. The dedicated cloud scheduler is not connected yet; a designated agent wallet can manually review and sign due payments.
There is no deployed contract ID or on-chain transaction evidence for it yet.

The future application integration must use the user's explicit approval,
verify the expected token contract and network, bind the submitted terms to that
approval, and verify confirmed transaction events before showing a payment as
successful. A dedicated agent signer must only hold the authority needed to call
the approved payment. The contract extends its instance and code lifetime when
invoked; a deployment should also account for restoration of archived entries
after inactivity.


## Verified local baseline

On 19 December 2026, all seven contract tests passed against Soroban SDK
28.0.0. Stellar CLI 28.1.0 successfully built the optimized 7,226-byte WASM
from the same source (SHA-256
195330305033beb6abb0441dbd4b2529761991c20ca618ea2a02995557dd8328).

This is local build verification, not a deployed contract or network receipt.

## PayEven application integration

The API uses the existing per-vault session and PIN gate, builds testnet XDR
for the owner-approved terms, and relays only the exact envelope signed by the
expected wallet. It verifies the deployed instance's WASM hash before reading or
invoking it. Confirmation is retrieved from Stellar RPC; a submitted transaction
is never reported as confirmed solely because the wallet signed it.
Allowance IDs and pending transaction references are stored per PayEven vault
in the browser, and confirmed or failed transaction references survive refresh
on that device.

For local development use an isolated database. Ask Bob "Pay 2 XLM every 7
days on Stellar" or open Stellar allowances from the dashboard or Wallet.
Configure STELLAR_ALLOWANCE_WASM_HASH on the backend only after the exact
contract WASM is uploaded on Stellar Testnet. STELLAR_ALLOWANCE_RPC_URL is
optional and defaults to https://soroban-testnet.stellar.org; the API checks the
network passphrase. No production or Testnet deployment is included here.
With no configured hash, wallet signing and transaction actions are disabled
and the draft form remains available.

The current demonstration supports native XLM and a connected Stellar wallet.
Creation and funding are separate reviewed transactions. The agent must sign a
due-payment transaction, and unattended scheduling and server-side persistence
of allowance IDs/history remain future integration tasks.