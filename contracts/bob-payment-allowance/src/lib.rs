#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, Env,
};

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum AllowanceError {
    InvalidPolicy = 1,
    InvalidAmount = 2,
    Revoked = 3,
    Expired = 4,
    TooEarly = 5,
    WrongSequence = 6,
    BudgetExhausted = 7,
    InsufficientFunds = 8,
    StillActive = 9,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Terms {
    pub owner: Address,
    pub agent: Address,
    pub asset: Address,
    pub recipient: Address,
    pub payment_amount: i128,
    pub total_budget: i128,
    pub first_due: u64,
    pub interval_seconds: u64,
    pub expires_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Allowance {
    pub terms: Terms,
    pub spent: i128,
    pub next_due: u64,
    pub next_sequence: u64,
    pub revoked: bool,
}

#[contracttype]
enum Key {
    Allowance,
}

#[contractevent]
pub struct Payment {
    #[topic]
    pub recipient: Address,
    pub sequence: u64,
    pub amount: i128,
    pub total_spent: i128,
}

#[contractevent]
pub struct Revoked {
    #[topic]
    pub owner: Address,
}

#[contract]
pub struct BobPaymentAllowance;

fn keep_alive(env: &Env) {
    let max_ttl = env.storage().max_ttl();
    env.storage().instance().extend_ttl(max_ttl / 2, max_ttl);
}

fn load(env: &Env) -> Allowance {
    keep_alive(env);
    env.storage().instance().get(&Key::Allowance).unwrap()
}

fn save(env: &Env, allowance: &Allowance) {
    env.storage().instance().set(&Key::Allowance, allowance);
}

fn require_active(env: &Env, allowance: &Allowance) -> Result<(), AllowanceError> {
    if allowance.revoked {
        return Err(AllowanceError::Revoked);
    }
    if env.ledger().timestamp() >= allowance.terms.expires_at {
        return Err(AllowanceError::Expired);
    }
    Ok(())
}

#[contractimpl]
impl BobPaymentAllowance {
    // Each deployed instance is a separate, owner-authorised payment allowance.
    pub fn __constructor(env: Env, terms: Terms) -> Result<(), AllowanceError> {
        terms.owner.require_auth();
        let now = env.ledger().timestamp();
        let contract = env.current_contract_address();
        if terms.owner == contract
            || terms.agent == contract
            || terms.asset == contract
            || terms.recipient == contract
            || terms.payment_amount <= 0
            || terms.total_budget < terms.payment_amount
            || terms.interval_seconds == 0
            || terms.first_due < now
            || terms.expires_at <= terms.first_due
        {
            return Err(AllowanceError::InvalidPolicy);
        }

        let allowance = Allowance {
            next_due: terms.first_due,
            terms,
            spent: 0,
            next_sequence: 1,
            revoked: false,
        };
        save(&env, &allowance);
        keep_alive(&env);
        Ok(())
    }

    // The owner funds an allowance with an actual Stellar Asset Contract token.
    pub fn fund(env: Env, amount: i128) -> Result<(), AllowanceError> {
        let allowance = load(&env);
        allowance.terms.owner.require_auth();
        require_active(&env, &allowance)?;
        if amount <= 0 {
            return Err(AllowanceError::InvalidAmount);
        }
        let token = token::Client::new(&env, &allowance.terms.asset);
        let contract = env.current_contract_address();
        let remaining = allowance.terms.total_budget - allowance.spent;
        let available = token.balance(&contract);
        if available >= remaining || amount > remaining - available {
            return Err(AllowanceError::BudgetExhausted);
        }
        token.transfer(&allowance.terms.owner, &contract, &amount);
        Ok(())
    }

    // Bob can invoke this only through the designated agent's authorisation.
    // The amount, asset, destination and timing come exclusively from the owner's terms.
    pub fn pay(env: Env, sequence: u64) -> Result<i128, AllowanceError> {
        let mut allowance = load(&env);
        allowance.terms.agent.require_auth();
        require_active(&env, &allowance)?;
        if sequence != allowance.next_sequence {
            return Err(AllowanceError::WrongSequence);
        }

        let now = env.ledger().timestamp();
        if now < allowance.next_due {
            return Err(AllowanceError::TooEarly);
        }
        let amount = allowance.terms.payment_amount;
        if amount > allowance.terms.total_budget - allowance.spent {
            return Err(AllowanceError::BudgetExhausted);
        }
        let token = token::Client::new(&env, &allowance.terms.asset);
        let contract = env.current_contract_address();
        if token.balance(&contract) < amount {
            return Err(AllowanceError::InsufficientFunds);
        }

        allowance.spent += amount;
        allowance.next_sequence = sequence.checked_add(1).ok_or(AllowanceError::InvalidPolicy)?;
        // Late payments do not unlock multiple overdue transfers.
        allowance.next_due = now.checked_add(allowance.terms.interval_seconds)
            .ok_or(AllowanceError::InvalidPolicy)?;
        save(&env, &allowance);
        token.transfer(&contract, &allowance.terms.recipient, &amount);
        let event = Payment {
            recipient: allowance.terms.recipient,
            sequence,
            amount,
            total_spent: allowance.spent,
        };
        event.publish(&env);
        Ok(amount)
    }

    pub fn revoke(env: Env) {
        let mut allowance = load(&env);
        allowance.terms.owner.require_auth();
        allowance.revoked = true;
        let event = Revoked {
            owner: allowance.terms.owner.clone(),
        };
        save(&env, &allowance);
        event.publish(&env);
    }

    // The owner can recover every unused token after revocation or expiry.
    pub fn withdraw(env: Env, amount: i128) -> Result<(), AllowanceError> {
        let allowance = load(&env);
        allowance.terms.owner.require_auth();
        if !allowance.revoked && env.ledger().timestamp() < allowance.terms.expires_at {
            return Err(AllowanceError::StillActive);
        }
        if amount <= 0 {
            return Err(AllowanceError::InvalidAmount);
        }
        let token = token::Client::new(&env, &allowance.terms.asset);
        let contract = env.current_contract_address();
        if token.balance(&contract) < amount {
            return Err(AllowanceError::InsufficientFunds);
        }
        token.transfer(&contract, &allowance.terms.owner, &amount);
        Ok(())
    }

    pub fn status(env: Env) -> Allowance {
        load(&env)
    }

    pub fn balance(env: Env) -> i128 {
        let allowance = load(&env);
        token::Client::new(&env, &allowance.terms.asset).balance(&env.current_contract_address())
    }
}

#[cfg(test)]
mod test;
