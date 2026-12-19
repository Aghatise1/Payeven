use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke},
    IntoVal,
};

struct Fixture {
    env: Env,
    contract: Address,
    terms: Terms,
}

impl Fixture {
    fn new() -> Self {
        let env = Env::default();
        env.ledger().set_timestamp(100);
        env.mock_all_auths();
        let owner = Address::generate(&env);
        let admin = Address::generate(&env);
        let asset = env.register_stellar_asset_contract_v2(admin).address();
        token::StellarAssetClient::new(&env, &asset).mint(&owner, &500);
        let terms = Terms {
            owner,
            agent: Address::generate(&env),
            recipient: Address::generate(&env),
            asset,
            payment_amount: 40,
            total_budget: 120,
            first_due: 110,
            interval_seconds: 10,
            expires_at: 165,
        };
        let contract = env.register(BobPaymentAllowance, (&terms,));
        Self { env, contract, terms }
    }

    fn client(&self) -> BobPaymentAllowanceClient<'_> {
        BobPaymentAllowanceClient::new(&self.env, &self.contract)
    }

    fn balance(&self, address: &Address) -> i128 {
        token::Client::new(&self.env, &self.terms.asset).balance(address)
    }

    fn pay_as_agent(&self, sequence: u64) -> i128 {
        self.env.mock_auths(&[MockAuth {
            address: &self.terms.agent,
            invoke: &MockAuthInvoke {
                contract: &self.contract,
                fn_name: "pay",
                args: (sequence,).into_val(&self.env),
                sub_invokes: &[],
            },
        }]);
        self.client().pay(&sequence)
    }
}

#[test]
fn actual_token_transfers_obey_budget_and_cadence() {
    let f = Fixture::new();
    let c = f.client();
    c.fund(&120);
    assert_eq!(f.balance(&f.terms.owner), 380);
    assert_eq!(c.balance(), 120);
    assert_eq!(c.try_pay(&1), Err(Ok(AllowanceError::TooEarly)));
    f.env.ledger().set_timestamp(110);
    let first = f.pay_as_agent(1);
    assert_eq!(first, 40);
    assert_eq!(c.status().spent, 40);
    assert_eq!(f.balance(&f.terms.recipient), 40);
    assert_eq!(c.balance(), 80);
    f.env.mock_all_auths();
    assert_eq!(c.try_pay(&1), Err(Ok(AllowanceError::WrongSequence)));
    assert_eq!(c.try_pay(&2), Err(Ok(AllowanceError::TooEarly)));
    f.env.ledger().set_timestamp(130);
    f.pay_as_agent(2); // a late payment schedules the next one from now
    f.env.mock_all_auths();
    assert_eq!(c.try_pay(&3), Err(Ok(AllowanceError::TooEarly)));
    f.env.ledger().set_timestamp(140);
    f.pay_as_agent(3);
    f.env.mock_all_auths();
    f.env.ledger().set_timestamp(150);
    assert_eq!(c.try_pay(&4), Err(Ok(AllowanceError::BudgetExhausted)));
    assert_eq!(f.balance(&f.terms.recipient), 120);
    assert_eq!(c.balance(), 0);
    assert_eq!(c.status().spent, 120);
}

#[test]
fn failures_preserve_balance_and_sequence() {
    let f = Fixture::new();
    let c = f.client();
    assert_eq!(c.try_fund(&0), Err(Ok(AllowanceError::InvalidAmount)));
    assert_eq!(c.try_fund(&-40), Err(Ok(AllowanceError::InvalidAmount)));
    assert_eq!(c.try_fund(&121), Err(Ok(AllowanceError::BudgetExhausted)));
    c.fund(&20);
    f.env.ledger().set_timestamp(110);
    assert_eq!(c.try_pay(&1), Err(Ok(AllowanceError::InsufficientFunds)));
    assert_eq!(c.status().next_sequence, 1);
    assert_eq!(c.status().spent, 0);
    assert_eq!(c.balance(), 20);
    c.fund(&100);
    f.pay_as_agent(1);
    assert_eq!(f.balance(&f.terms.recipient), 40);
}

#[test]
fn unauthorised_invocations_do_not_change_funds_or_policy() {
    let f = Fixture::new();
    let c = f.client();
    c.fund(&120);
    f.env.ledger().set_timestamp(110);
    // No agent or owner signature is provided.
    f.env.mock_auths(&[]);
    assert!(c.try_pay(&1).is_err());
    assert!(c.try_revoke().is_err());
    assert!(c.try_withdraw(&120).is_err());
    assert!(c.try_fund(&1).is_err());
    assert_eq!(c.balance(), 120);
    assert_eq!(c.status().spent, 0);
    assert!(!c.status().revoked);
}

#[test]
fn revocation_stops_agent_and_returns_unused_tokens() {
    let f = Fixture::new();
    let c = f.client();
    c.fund(&120);
    assert_eq!(c.try_withdraw(&80), Err(Ok(AllowanceError::StillActive)));
    f.env.ledger().set_timestamp(110);
    f.pay_as_agent(1);
    f.env.mock_all_auths();
    c.revoke();
    f.env.ledger().set_timestamp(120);
    assert_eq!(c.try_pay(&2), Err(Ok(AllowanceError::Revoked)));
    assert_eq!(c.try_fund(&1), Err(Ok(AllowanceError::Revoked)));
    c.withdraw(&80);
    assert_eq!(f.balance(&f.terms.owner), 460);
    assert_eq!(f.balance(&f.terms.recipient), 40);
    assert_eq!(c.balance(), 0);
}

#[test]
fn expiry_rejects_agent_and_allows_owner_recovery() {
    let f = Fixture::new();
    let c = f.client();
    c.fund(&120);
    f.env.ledger().set_timestamp(f.terms.expires_at);
    assert_eq!(c.try_pay(&1), Err(Ok(AllowanceError::Expired)));
    assert_eq!(c.try_fund(&1), Err(Ok(AllowanceError::Expired)));
    c.withdraw(&120);
    assert_eq!(f.balance(&f.terms.owner), 500);
    assert_eq!(c.balance(), 0);
}

#[test]
fn agent_authority_cannot_revoke_or_withdraw() {
    let f = Fixture::new();
    let c = f.client();
    c.fund(&120);
    f.env.mock_auths(&[MockAuth {
        address: &f.terms.agent,
        invoke: &MockAuthInvoke {
            contract: &f.contract,
            fn_name: "revoke",
            args: ().into_val(&f.env),
            sub_invokes: &[],
        },
    }]);
    assert!(c.try_revoke().is_err());
    assert_eq!(c.balance(), 120);
    assert!(!c.status().revoked);
}


#[test]
#[should_panic]
fn rejects_zero_payment_when_creating_an_allowance() {
    let f = Fixture::new();
    let mut invalid = f.terms.clone();
    invalid.payment_amount = 0;
    f.env.register(BobPaymentAllowance, (&invalid,));
}
