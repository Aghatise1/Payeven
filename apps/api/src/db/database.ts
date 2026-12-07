import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export interface VaultRow {
  id: string;
  display_name: string;
  wallet_mode: string;
  stellar_public_key: string;
  stellar_secret_key: string | null;
  yield_vault_public_key: string;
  yield_vault_secret_key: string | null;
  main_balance_ngn: number;
  yield_balance_ngn: number;
  yield_apy: number;
  total_saved_ngn: number;
  autonomy_mode: string;
  turbo_policy_json: string | null;
  created_at: string;
}

export class PayFairDatabase {
  public readonly db: DatabaseSync;

  constructor(dbFilePath: string) {
    if (dbFilePath !== ":memory:") {
      const dir = path.dirname(dbFilePath);
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new DatabaseSync(dbFilePath);
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS vaults (
        id TEXT PRIMARY KEY,
        display_name TEXT NOT NULL,
        wallet_mode TEXT NOT NULL,
        stellar_public_key TEXT NOT NULL,
        stellar_secret_key TEXT,
        yield_vault_public_key TEXT NOT NULL,
        yield_vault_secret_key TEXT,
        main_balance_ngn REAL NOT NULL,
        yield_balance_ngn REAL NOT NULL,
        yield_apy REAL NOT NULL DEFAULT 14.5,
        total_saved_ngn REAL NOT NULL DEFAULT 0,
        autonomy_mode TEXT NOT NULL DEFAULT 'ASK_FIRST',
        turbo_policy_json TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sub_cards (
        id TEXT PRIMARY KEY,
        vault_id TEXT NOT NULL,
        slot_index INTEGER NOT NULL,
        label TEXT NOT NULL,
        category TEXT NOT NULL,
        linked_service TEXT NOT NULL,
        tag TEXT NOT NULL,
        masked_pan TEXT NOT NULL,
        full_pseudo_pan TEXT NOT NULL,
        last4 TEXT NOT NULL,
        expiry TEXT NOT NULL,
        cvv TEXT NOT NULL,
        accent_tone TEXT NOT NULL DEFAULT 'emerald',
        monthly_budget_ngn REAL NOT NULL,
        allocated_balance_ngn REAL NOT NULL,
        spent_this_month_ngn REAL NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        inactivity_threshold_days INTEGER NOT NULL DEFAULT 14,
        next_billing_date TEXT NOT NULL,
        auto_sweep_enabled INTEGER NOT NULL DEFAULT 1,
        is_free_trial INTEGER NOT NULL DEFAULT 0,
        trial_days_total INTEGER,
        trial_days_remaining INTEGER,
        cancellation_memo TEXT,
        activity_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (vault_id) REFERENCES vaults(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS agent_tasks (
        id TEXT PRIMARY KEY,
        vault_id TEXT NOT NULL,
        title TEXT NOT NULL,
        tag TEXT NOT NULL,
        task_type TEXT NOT NULL,
        linked_card_id TEXT,
        schedule TEXT NOT NULL,
        recipients_json TEXT NOT NULL,
        total_amount_ngn REAL NOT NULL,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        last_run_at TEXT,
        last_tx_hash TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (vault_id) REFERENCES vaults(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS agent_proposals (
        id TEXT PRIMARY KEY,
        vault_id TEXT NOT NULL,
        action_type TEXT NOT NULL,
        title TEXT NOT NULL,
        reasoning TEXT NOT NULL,
        card_id TEXT,
        task_id TEXT,
        amount_ngn REAL NOT NULL DEFAULT 0,
        projected_annual_yield_ngn REAL NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'PENDING_APPROVAL',
        stellar_tx_hash TEXT,
        created_at TEXT NOT NULL,
        resolved_at TEXT,
        FOREIGN KEY (vault_id) REFERENCES vaults(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS ledger_transactions (
        id TEXT PRIMARY KEY,
        vault_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        amount_ngn REAL NOT NULL,
        amount_xlm REAL NOT NULL,
        tag TEXT NOT NULL,
        status TEXT NOT NULL,
        stellar_tx_hash TEXT,
        stellar_explorer_url TEXT,
        metadata_json TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (vault_id) REFERENCES vaults(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        password_salt TEXT NOT NULL,
        vault_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (vault_id) REFERENCES vaults(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
    `);

    // Safe additive migrations for existing SQLite databases
    const migrations = [
      "ALTER TABLE sub_cards ADD COLUMN is_free_trial INTEGER NOT NULL DEFAULT 0",
      "ALTER TABLE sub_cards ADD COLUMN trial_days_total INTEGER",
      "ALTER TABLE sub_cards ADD COLUMN trial_days_remaining INTEGER",
      "ALTER TABLE sub_cards ADD COLUMN cancellation_memo TEXT",
    ];
    for (const sql of migrations) {
      try {
        this.db.exec(sql);
      } catch {
        // Column already exists
      }
    }
  }

  public generateId(prefix: string): string {
    return `${prefix}_${crypto.randomBytes(6).toString("hex")}`;
  }
}
