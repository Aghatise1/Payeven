module payeven::payeven_vault {
    use sui::balance::{Self, Balance};
    use sui::coin::{Self, Coin};
    use sui::sui::SUI;

    const E_PAUSED: u64 = 1;
    const E_INSUFFICIENT_BALANCE: u64 = 2;

    public struct Vault has key, store {
        id: UID,
        owner: address,
        balance: Balance<SUI>,
        monthly_cap: u64,
        paused: bool,
    }

    public fun create_vault(monthly_cap: u64, ctx: &mut TxContext) {
        let sender = tx_context::sender(ctx);
        let vault = Vault {
            id: object::new(ctx),
            owner: sender,
            balance: balance::zero<SUI>(),
            monthly_cap,
            paused: false,
        };
        transfer::transfer(vault, sender);
    }

    public fun deposit(vault: &mut Vault, payment: Coin<SUI>) {
        let added = coin::into_balance(payment);
        balance::join(&mut vault.balance, added);
    }

    public fun set_paused(vault: &mut Vault, paused: bool, ctx: &TxContext) {
        assert!(vault.owner == tx_context::sender(ctx), 0);
        vault.paused = paused;
    }

    public fun withdraw(
        vault: &mut Vault,
        amount: u64,
        recipient: address,
        ctx: &mut TxContext
    ) {
        assert!(vault.owner == tx_context::sender(ctx), 0);
        assert!(!vault.paused, E_PAUSED);
        assert!(balance::value(&vault.balance) >= amount, E_INSUFFICIENT_BALANCE);
        let withdrawn = coin::take(&mut vault.balance, amount, ctx);
        transfer::public_transfer(withdrawn, recipient);
    }
}
