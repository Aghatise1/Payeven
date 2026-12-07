#![cfg(test)]
use super::*;
use soroban_sdk::{testutils::Address as _, vec, BytesN, Env, Symbol};

#[test]
fn enforces_ten_sub_card_cap_and_sweeps_idle_balance_to_yield() {
    let env = Env::default();
    env.mock_all_auths();

    let contract_id = env.register(PayFairVaultContract, ());
    let client = PayFairVaultContractClient::new(&env, &contract_id);

    let owner = Address::generate(&env);
    client.initialize(&owner, &500_000);

    for i in 1..=10 {
        let card = client.create_sub_card(&Symbol::new(&env, "sub"), &5_000, &15_000);
        assert_eq!(card.slot_id, i);
    }

    // 11th card must fail with MaxSubCardsReached
    let overflow = client.try_create_sub_card(&Symbol::new(&env, "extra"), &5_000, &1_000);
    assert!(overflow.is_err());

    // Freeze slot 1 (Spotify) & sweep 15,000 idle allocation into Yield Vault
    let state = client.freeze_and_sweep(&owner, &1, &true);
    assert_eq!(state.yield_balance, 15_000);
    assert_eq!(state.total_saved, 5_000);

    let card1 = client.get_card(&1);
    assert!(card1.frozen);
    assert_eq!(card1.allocated_balance, 0);
}

#[test]
fn supports_signed_turbo_delegation_and_emergency_kill_switch() {
    let env = Env::default();
    env.mock_all_auths();

    let contract_id = env.register(PayFairVaultContract, ());
    let client = PayFairVaultContractClient::new(&env, &contract_id);

    let owner = Address::generate(&env);
    let agent = Address::generate(&env);

    client.initialize(&owner, &200_000);
    client.create_sub_card(&Symbol::new(&env, "spotify"), &2_500, &12_000);

    // Before signing Turbo Agreement, agent cannot freeze & sweep
    assert!(client.try_freeze_and_sweep(&agent, &1, &true).is_err());

    // Sign Turbo Autonomy Agreement on-chain
    let hash = BytesN::from_array(&env, &[7u8; 32]);
    client.sign_turbo_policy(&agent, &50_000, &200_000, &hash);

    // Agent can now freeze & sweep within cap
    let state = client.freeze_and_sweep(&agent, &1, &true);
    assert_eq!(state.yield_balance, 12_000);

    // Agent can execute a JAMB batch payout within cap
    let amounts = vec![&env, 7_700, 7_700, 7_700];
    let paid = client.execute_batch_payout(&agent, &Symbol::new(&env, "jamb"), &amounts);
    assert_eq!(paid, 23_100);

    // Emergency Kill Switch revokes agent authority immediately
    client.activate_kill_switch();
    assert!(client
        .try_execute_batch_payout(&agent, &Symbol::new(&env, "jamb"), &amounts)
        .is_err());
}
