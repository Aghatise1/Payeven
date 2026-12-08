use anchor_lang::prelude::*;
use anchor_lang::system_program;

declare_id!("PayEvn1111111111111111111111111111111111111");

#[program]
pub mod payeven_vault {
    use super::*;

    pub fn initialize_vault(ctx: Context<InitializeVault>, monthly_cap_lamports: u64) -> Result<()> {
        let vault = &mut ctx.accounts.vault;
        vault.owner = ctx.accounts.owner.key();
        vault.monthly_cap_lamports = monthly_cap_lamports;
        vault.paused = false;
        vault.bump = ctx.bumps.vault;
        Ok(())
    }

    pub fn deposit_sol(ctx: Context<DepositSol>, lamports: u64) -> Result<()> {
        require!(lamports > 0, PayEvenError::ZeroAmount);
        let cpi_ctx = CpiContext::new(
            ctx.accounts.system_program.to_account_info(),
            system_program::Transfer {
                from: ctx.accounts.owner.to_account_info(),
                to: ctx.accounts.vault.to_account_info(),
            },
        );
        system_program::transfer(cpi_ctx, lamports)
    }

    pub fn set_paused(ctx: Context<UpdateVault>, paused: bool) -> Result<()> {
        ctx.accounts.vault.paused = paused;
        Ok(())
    }

    pub fn withdraw_sol(ctx: Context<WithdrawSol>, lamports: u64) -> Result<()> {
        let vault = &mut ctx.accounts.vault;
        require!(!vault.paused, PayEvenError::VaultPaused);
        require!(lamports > 0, PayEvenError::ZeroAmount);
        **vault.to_account_info().try_borrow_mut_lamports()? -= lamports;
        **ctx.accounts.recipient.try_borrow_mut_lamports()? += lamports;
        Ok(())
    }
}

#[account]
pub struct VaultState {
    pub owner: Pubkey,
    pub monthly_cap_lamports: u64,
    pub paused: bool,
    pub bump: u8,
}

#[derive(Accounts)]
pub struct InitializeVault<'info> {
    #[account(
        init,
        payer = owner,
        space = 8 + 32 + 8 + 1 + 1,
        seeds = [b"payeven_vault", owner.key().as_ref()],
        bump
    )]
    pub vault: Account<'info, VaultState>,
    #[account(mut)]
    pub owner: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct DepositSol<'info> {
    #[account(mut, seeds = [b"payeven_vault", owner.key().as_ref()], bump = vault.bump, has_one = owner)]
    pub vault: Account<'info, VaultState>,
    #[account(mut)]
    pub owner: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct UpdateVault<'info> {
    #[account(mut, seeds = [b"payeven_vault", owner.key().as_ref()], bump = vault.bump, has_one = owner)]
    pub vault: Account<'info, VaultState>,
    pub owner: Signer<'info>,
}

#[derive(Accounts)]
pub struct WithdrawSol<'info> {
    #[account(mut, seeds = [b"payeven_vault", owner.key().as_ref()], bump = vault.bump, has_one = owner)]
    pub vault: Account<'info, VaultState>,
    pub owner: Signer<'info>,
    /// CHECK: Recipient SOL address verified by owner signature
    #[account(mut)]
    pub recipient: AccountInfo<'info>,
}

#[error_code]
pub enum PayEvenError {
    #[msg("Amount must be greater than zero.")]
    ZeroAmount,
    #[msg("Vault is currently paused.")]
    VaultPaused,
}
