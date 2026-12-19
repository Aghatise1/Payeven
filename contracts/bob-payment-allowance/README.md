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
The contract is not connected to existing Bob chat, the scheduler or wallet UI.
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
