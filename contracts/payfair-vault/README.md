# PayFair Soroban Vault Smart Contract (`contracts/payfair-vault`)

This Rust/WASM smart contract enforces PayFair's core treasury invariants directly on **Stellar Soroban**:
- Hard cap of **10 virtual sub-cards** per account (`MAX_SUB_CARDS = 10`)
- Card **freeze & idle-to-yield sweep** accounting (`freeze_and_sweep`)
- Delegated **Turbo Autonomous Mode** with SHA-256 agreement hash anchoring and per-transaction caps (`sign_turbo_policy`)
- Instant on-chain **Emergency Kill Switch** (`activate_kill_switch`)
- Atomic **tagged batch payouts** (`execute_batch_payout`)

## Build, Test & Deploy to Stellar Testnet

Install Rust (`wasm32-unknown-unknown`) and `stellar-cli`, then run:

```bash
# Run Soroban contract unit tests
cargo test

# Compile to WASM
stellar contract build

# Deploy to Stellar Testnet
stellar contract deploy \
  --wasm target/wasm32-unknown-unknown/release/payfair_vault.wasm \
  --source payfair-deployer \
  --network testnet
```

Copy the returned contract ID into `STELLAR_CONTRACT_ID` in `.env`.
