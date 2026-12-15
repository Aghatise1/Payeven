ALTER TABLE payeven_private.vaults ADD COLUMN IF NOT EXISTS bob_memory_json TEXT;
CREATE INDEX IF NOT EXISTS ledger_vault_activity ON payeven_private.ledger_transactions(vault_id, created_at);
