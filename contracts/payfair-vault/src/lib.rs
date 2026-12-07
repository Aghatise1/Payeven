#![no_std]
use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, Address, BytesN, Env,
    Symbol, Vec,
};

pub const MAX_SUB_CARDS: u32 = 10;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum VaultError {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    MaxSubCardsReached = 3,
    CardNotFound = 4,
    InsufficientMainBalance = 5,
    CardFrozen = 6,
    TurboNotActive = 7,
    ExceedsPerTxCap = 8,
    UnauthorizedCaller = 9,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SubCardPolicy {
    pub slot_id: u32,
    pub tag: Symbol,
    pub monthly_budget: i128,
    pub allocated_balance: i128,
    pub frozen: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TurboPolicy {
    pub agent_signer: Address,
    pub max_per_tx: i128,
    pub max_monthly: i128,
    pub agreement_hash: BytesN<32>,
    pub active: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct VaultState {
    pub owner: Address,
    pub main_balance: i128,
    pub yield_balance: i128,
    pub total_saved: i128,
    pub card_count: u32,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    State,
    Card(u32),
    Turbo,
}

#[contract]
pub struct PayFairVaultContract;

#[contractimpl]
impl PayFairVaultContract {
    /// Initializes a PayFair Vault for a Stellar account owner.
    pub fn initialize(env: Env, owner: Address, initial_balance: i128) -> Result<VaultState, VaultError> {
        if env.storage().instance().has(&DataKey::State) {
            return Err(VaultError::AlreadyInitialized);
        }
        owner.require_auth();

        let state = VaultState {
            owner: owner.clone(),
            main_balance: initial_balance,
            yield_balance: 0,
            total_saved: 0,
            card_count: 0,
        };
        env.storage().instance().set(&DataKey::State, &state);
        env.events().publish((symbol_short!("init"), owner), initial_balance);
        Ok(state)
    }

    /// Creates a purpose-isolated virtual sub-card slot (hard-capped at 10 per account).
    pub fn create_sub_card(
        env: Env,
        tag: Symbol,
        monthly_budget: i128,
        initial_allocation: i128,
    ) -> Result<SubCardPolicy, VaultError> {
        let mut state: VaultState = env
            .storage()
            .instance()
            .get(&DataKey::State)
            .ok_or(VaultError::NotInitialized)?;
        state.owner.require_auth();

        if state.card_count >= MAX_SUB_CARDS {
            return Err(VaultError::MaxSubCardsReached);
        }
        if initial_allocation > state.main_balance {
            return Err(VaultError::InsufficientMainBalance);
        }

        let slot_id = state.card_count + 1;
        state.main_balance -= initial_allocation;
        state.card_count = slot_id;

        let card = SubCardPolicy {
            slot_id,
            tag: tag.clone(),
            monthly_budget,
            allocated_balance: initial_allocation,
            frozen: false,
        };

        env.storage().persistent().set(&DataKey::Card(slot_id), &card);
        env.storage().instance().set(&DataKey::State, &state);
        env.events()
            .publish((symbol_short!("new_card"), slot_id), (tag, initial_allocation));
        Ok(card)
    }

    /// Freezes an inactive sub-card and optionally sweeps its idle balance into the Yield Vault.
    /// Callable by the owner directly OR by the delegated AI agent signer when Turbo Mode is active.
    pub fn freeze_and_sweep(
        env: Env,
        caller: Address,
        slot_id: u32,
        sweep_to_yield: bool,
    ) -> Result<VaultState, VaultError> {
        let mut state: VaultState = env
            .storage()
            .instance()
            .get(&DataKey::State)
            .ok_or(VaultError::NotInitialized)?;

        caller.require_auth();

        let mut card: SubCardPolicy = env
            .storage()
            .persistent()
            .get(&DataKey::Card(slot_id))
            .ok_or(VaultError::CardNotFound)?;

        if caller != state.owner {
            let turbo: TurboPolicy = env
                .storage()
                .instance()
                .get(&DataKey::Turbo)
                .ok_or(VaultError::TurboNotActive)?;
            if !turbo.active || turbo.agent_signer != caller {
                return Err(VaultError::UnauthorizedCaller);
            }
            if sweep_to_yield && card.allocated_balance > turbo.max_per_tx {
                return Err(VaultError::ExceedsPerTxCap);
            }
        }

        card.frozen = true;
        let mut swept = 0i128;
        if sweep_to_yield && card.allocated_balance > 0 {
            swept = card.allocated_balance;
            card.allocated_balance = 0;
            state.yield_balance += swept;
        }
        state.total_saved += card.monthly_budget;

        env.storage().persistent().set(&DataKey::Card(slot_id), &card);
        env.storage().instance().set(&DataKey::State, &state);
        env.events()
            .publish((symbol_short!("sweep"), slot_id), swept);
        Ok(state)
    }

    /// Signs and activates Turbo Autonomous Mode by anchoring the SHA-256 agreement hash on-chain.
    pub fn sign_turbo_policy(
        env: Env,
        agent_signer: Address,
        max_per_tx: i128,
        max_monthly: i128,
        agreement_hash: BytesN<32>,
    ) -> Result<TurboPolicy, VaultError> {
        let state: VaultState = env
            .storage()
            .instance()
            .get(&DataKey::State)
            .ok_or(VaultError::NotInitialized)?;
        state.owner.require_auth();

        let policy = TurboPolicy {
            agent_signer: agent_signer.clone(),
            max_per_tx,
            max_monthly,
            agreement_hash: agreement_hash.clone(),
            active: true,
        };
        env.storage().instance().set(&DataKey::Turbo, &policy);
        env.events()
            .publish((symbol_short!("turbo_on"), agent_signer), agreement_hash);
        Ok(policy)
    }

    /// Emergency Kill Switch: immediately revokes Turbo Autonomous Mode on-chain.
    pub fn activate_kill_switch(env: Env) -> Result<bool, VaultError> {
        let state: VaultState = env
            .storage()
            .instance()
            .get(&DataKey::State)
            .ok_or(VaultError::NotInitialized)?;
        state.owner.require_auth();

        if let Some(mut policy) = env.storage().instance().get::<DataKey, TurboPolicy>(&DataKey::Turbo) {
            policy.active = false;
            env.storage().instance().set(&DataKey::Turbo, &policy);
        }
        env.events()
            .publish((symbol_short!("kill_sw"), state.owner), true);
        Ok(true)
    }

    /// Records an atomic batch payout (e.g. Monthly Salary or JAMB Batch) from the Main Vault.
    pub fn execute_batch_payout(
        env: Env,
        caller: Address,
        tag: Symbol,
        amounts: Vec<i128>,
    ) -> Result<i128, VaultError> {
        let mut state: VaultState = env
            .storage()
            .instance()
            .get(&DataKey::State)
            .ok_or(VaultError::NotInitialized)?;
        caller.require_auth();

        let mut total = 0i128;
        for amt in amounts.iter() {
            total += amt;
        }

        if caller != state.owner {
            let turbo: TurboPolicy = env
                .storage()
                .instance()
                .get(&DataKey::Turbo)
                .ok_or(VaultError::TurboNotActive)?;
            if !turbo.active || turbo.agent_signer != caller {
                return Err(VaultError::UnauthorizedCaller);
            }
            if total > turbo.max_per_tx {
                return Err(VaultError::ExceedsPerTxCap);
            }
        }

        if total > state.main_balance {
            return Err(VaultError::InsufficientMainBalance);
        }

        state.main_balance -= total;
        env.storage().instance().set(&DataKey::State, &state);
        env.events()
            .publish((symbol_short!("batch"), tag), (amounts.len(), total));
        Ok(total)
    }

    pub fn get_state(env: Env) -> Result<VaultState, VaultError> {
        env.storage()
            .instance()
            .get(&DataKey::State)
            .ok_or(VaultError::NotInitialized)
    }

    pub fn get_card(env: Env, slot_id: u32) -> Result<SubCardPolicy, VaultError> {
        env.storage()
            .persistent()
            .get(&DataKey::Card(slot_id))
            .ok_or(VaultError::CardNotFound)
    }
}

#[cfg(test)]
mod test;
