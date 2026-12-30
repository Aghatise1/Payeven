import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { connectPostgres, sqliteQueries, type DatabaseQueries } from "./queries.js";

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
  bob_autopilot_json?: string | null;
  autopilot_reserve_kobo?: number;
  created_at: string;
}

const tablesSql = `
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

      CREATE TABLE IF NOT EXISTS auth_email_codes (
        email TEXT NOT NULL,
        purpose TEXT NOT NULL,
        digest TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        resend_after INTEGER NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (email, purpose)
      );

      CREATE TABLE IF NOT EXISTS bob_test_wallets (
        vault_id TEXT PRIMARY KEY REFERENCES vaults(id) ON DELETE CASCADE,
        address TEXT NOT NULL UNIQUE, encrypted_seed TEXT NOT NULL,
        enabled_session TEXT, revision TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS bob_test_payments (
        vault_id TEXT NOT NULL REFERENCES bob_test_wallets(vault_id) ON DELETE CASCADE,
        request_id TEXT NOT NULL, destination TEXT NOT NULL, amount TEXT NOT NULL,
        tx_hash TEXT NOT NULL UNIQUE, status TEXT NOT NULL, created_at TEXT NOT NULL,
        PRIMARY KEY (vault_id, request_id)
      );
      CREATE TABLE IF NOT EXISTS bob_threads (
        vault_id TEXT NOT NULL REFERENCES vaults(id) ON DELETE CASCADE,
        thread_id TEXT NOT NULL,
        messages_json TEXT NOT NULL,
        revision INTEGER NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY(vault_id, thread_id)
      );

      CREATE TABLE IF NOT EXISTS wallet_chains (
        id TEXT PRIMARY KEY,
        vault_id TEXT NOT NULL,
        chain_id TEXT NOT NULL,
        family TEXT NOT NULL,
        network_name TEXT NOT NULL,
        symbol TEXT NOT NULL,
        address TEXT NOT NULL,
        secret_key TEXT,
        balance_native REAL NOT NULL DEFAULT 0,
        usd_rate REAL NOT NULL DEFAULT 1,
        balance_usd REAL NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        UNIQUE(vault_id, chain_id),
        FOREIGN KEY (vault_id) REFERENCES vaults(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS price_trigger_rules (
        id TEXT PRIMARY KEY,
        vault_id TEXT NOT NULL,
        side TEXT NOT NULL,
        asset_symbol TEXT NOT NULL,
        direction TEXT NOT NULL,
        target_price_usd REAL NOT NULL,
        amount_usd REAL NOT NULL,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        last_checked_price_usd REAL,
        last_checked_at TEXT,
        triggered_at TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (vault_id) REFERENCES vaults(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS autopilot_allocations (
        id TEXT PRIMARY KEY,
        vault_id TEXT NOT NULL,
        task_id TEXT NOT NULL,
        allocated_kobo INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        UNIQUE(vault_id, task_id),
        FOREIGN KEY (vault_id) REFERENCES vaults(id) ON DELETE CASCADE,
        FOREIGN KEY (task_id) REFERENCES agent_tasks(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS autopilot_authorisations (
        id TEXT PRIMARY KEY,
        vault_id TEXT NOT NULL,
        task_id TEXT NOT NULL,
        max_amount_kobo INTEGER NOT NULL,
        recurrence TEXT NOT NULL,
        recipient_fingerprint TEXT NOT NULL,
        recipient_summary TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        approved_at TEXT NOT NULL,
        revoked_at TEXT,
        revoked_reason TEXT,
        UNIQUE(vault_id, task_id),
        FOREIGN KEY (vault_id) REFERENCES vaults(id) ON DELETE CASCADE,
        FOREIGN KEY (task_id) REFERENCES agent_tasks(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS autopilot_executions (
        id TEXT PRIMARY KEY,
        vault_id TEXT NOT NULL,
        task_id TEXT NOT NULL,
        cycle_key TEXT NOT NULL,
        status TEXT NOT NULL,
        amount_kobo INTEGER NOT NULL,
        ledger_tx_id TEXT,
        receipt_url TEXT,
        created_at TEXT NOT NULL,
        UNIQUE(vault_id, task_id, cycle_key),
        FOREIGN KEY (vault_id) REFERENCES vaults(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS emergency_pauses (
        id TEXT PRIMARY KEY,
        vault_id TEXT NOT NULL,
        task_id TEXT NOT NULL,
        released_kobo INTEGER NOT NULL DEFAULT 0,
        paused_at TEXT NOT NULL,
        resumed_at TEXT,
        next_eligible_cycle TEXT,
        FOREIGN KEY (vault_id) REFERENCES vaults(id) ON DELETE CASCADE,
        FOREIGN KEY (task_id) REFERENCES agent_tasks(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS weekly_report_settings (
        vault_id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 0,
        timezone TEXT NOT NULL DEFAULT 'Africa/Lagos',
        day_of_week INTEGER NOT NULL DEFAULT 1,
        hour_local INTEGER NOT NULL DEFAULT 8,
        unsubscribe_token TEXT NOT NULL UNIQUE,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (vault_id) REFERENCES vaults(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS weekly_report_deliveries (
        id TEXT PRIMARY KEY,
        vault_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        week_key TEXT NOT NULL,
        status TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        next_retry_at TEXT,
        sent_at TEXT,
        email_id TEXT,
        report_text TEXT,
        last_error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(vault_id, week_key),
        FOREIGN KEY (vault_id) REFERENCES vaults(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS stored_receipts (
        filename TEXT PRIMARY KEY,
        vault_id TEXT,
        payload_json TEXT NOT NULL,
        content_type TEXT NOT NULL DEFAULT 'application/json',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS stellar_allowances (
        contract_id TEXT PRIMARY KEY,
        vault_id TEXT NOT NULL,
        owner TEXT NOT NULL,
        agent TEXT NOT NULL,
        recipient TEXT NOT NULL,
        payment_amount TEXT NOT NULL,
        total_budget TEXT NOT NULL,
        spent TEXT NOT NULL DEFAULT '0',
        balance TEXT NOT NULL DEFAULT '0',
        next_due INTEGER NOT NULL DEFAULT 0,
        next_sequence TEXT NOT NULL DEFAULT '1',
        expires_at INTEGER NOT NULL DEFAULT 0,
        revoked INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (vault_id) REFERENCES vaults(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS stellar_allowance_events (
        tx_hash TEXT PRIMARY KEY,
        vault_id TEXT NOT NULL,
        contract_id TEXT NOT NULL,
        action TEXT NOT NULL,
        signer TEXT NOT NULL,
        amount_xlm TEXT,
        status TEXT NOT NULL,
        ledger INTEGER,
        expires_at INTEGER NOT NULL,
        receipt_url TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (vault_id) REFERENCES vaults(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        vault_id TEXT NOT NULL,
        name TEXT NOT NULL,
        client_name TEXT,
        notes TEXT,
        allocated_stroops TEXT NOT NULL DEFAULT '0',
        savings_allocated_stroops TEXT NOT NULL DEFAULT '0',
        committed_stroops TEXT NOT NULL DEFAULT '0',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (vault_id) REFERENCES vaults(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS bob_project_jobs (
        id TEXT PRIMARY KEY, vault_id TEXT NOT NULL REFERENCES vaults(id) ON DELETE CASCADE,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        auth_hash TEXT NOT NULL, turbo_hash TEXT NOT NULL, revision TEXT NOT NULL,
        command TEXT NOT NULL, due_at TEXT NOT NULL, state TEXT NOT NULL, reason TEXT
      );
      CREATE INDEX IF NOT EXISTS bob_jobs_due ON bob_project_jobs(state,due_at);
      CREATE UNIQUE INDEX IF NOT EXISTS bob_jobs_active ON bob_project_jobs(project_id)
        WHERE state IN ('scheduled','processing','submitted');

      CREATE TABLE IF NOT EXISTS project_collaborators (
        id TEXT PRIMARY KEY,
        vault_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        name TEXT NOT NULL,
        role TEXT,
        stellar_address TEXT NOT NULL,
        verified INTEGER NOT NULL DEFAULT 0,
        verified_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (vault_id) REFERENCES vaults(id) ON DELETE CASCADE,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS project_allocations (
        id TEXT PRIMARY KEY,
        vault_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        amount_stroops TEXT NOT NULL,
        status TEXT NOT NULL,
        note TEXT NOT NULL,
        idempotency_key TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (vault_id) REFERENCES vaults(id) ON DELETE CASCADE,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS payout_drafts (
        id TEXT PRIMARY KEY,
        vault_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        thread_id TEXT,
        version INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL DEFAULT 'DRAFT',
        asset TEXT NOT NULL DEFAULT 'XLM',
        estimated_fee_stroops TEXT NOT NULL DEFAULT '0',
        spendable_override_stroops TEXT,
        approval_hash TEXT,
        approved_version INTEGER,
        approved_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (vault_id) REFERENCES vaults(id) ON DELETE CASCADE,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS payout_draft_recipients (
        id TEXT PRIMARY KEY,
        draft_id TEXT NOT NULL,
        collaborator_id TEXT,
        name TEXT NOT NULL,
        stellar_address TEXT NOT NULL,
        amount_stroops TEXT NOT NULL,
        position INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (draft_id) REFERENCES payout_drafts(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS project_chat_context (
        vault_id TEXT NOT NULL,
        thread_id TEXT NOT NULL,
        active_project_id TEXT,
        active_draft_id TEXT,
        last_market_asset TEXT,
        pending_preference_json TEXT,
        pending_request_json TEXT,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (vault_id, thread_id),
        FOREIGN KEY (vault_id) REFERENCES vaults(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS bob_preferences (
        id TEXT PRIMARY KEY,
        vault_id TEXT NOT NULL,
        project_id TEXT,
        pref_key TEXT NOT NULL,
        pref_value TEXT NOT NULL,
        sensitive INTEGER NOT NULL DEFAULT 0,
        confirmed INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (vault_id) REFERENCES vaults(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS payout_attempts (
        id TEXT PRIMARY KEY,
        vault_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        draft_id TEXT NOT NULL,
        draft_version INTEGER NOT NULL,
        approval_hash TEXT NOT NULL,
        network TEXT NOT NULL DEFAULT 'STELLAR_TESTNET',
        source_account TEXT NOT NULL,
        expected_tx_hash TEXT NOT NULL,
        unsigned_xdr TEXT NOT NULL,
        memo_text TEXT NOT NULL,
        max_fee_stroops TEXT NOT NULL,
        charged_fee_stroops TEXT,
        sequence TEXT NOT NULL,
        time_bounds_max INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'PREPARED',
        submitted_tx_hash TEXT,
        ledger INTEGER,
        explorer_url TEXT,
        verified_operations_json TEXT,
        error_message TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (vault_id) REFERENCES vaults(id) ON DELETE CASCADE,
        FOREIGN KEY (draft_id) REFERENCES payout_drafts(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS project_invoices (
        id TEXT PRIMARY KEY,
        vault_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        reference TEXT NOT NULL UNIQUE,
        destination_address TEXT NOT NULL,
        asset TEXT NOT NULL DEFAULT 'XLM',
        amount_stroops TEXT NOT NULL,
        client_label TEXT,
        description TEXT,
        status TEXT NOT NULL DEFAULT 'OPEN',
        matched_tx_hash TEXT,
        matched_operation_id TEXT,
        matched_at TEXT,
        explorer_url TEXT,
        notification_sent INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (vault_id) REFERENCES vaults(id) ON DELETE CASCADE,
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS project_invoice_events (
        network TEXT NOT NULL,
        operation_id TEXT NOT NULL,
        vault_id TEXT NOT NULL,
        invoice_id TEXT,
        tx_hash TEXT NOT NULL,
        status TEXT NOT NULL,
        amount_stroops TEXT,
        memo TEXT,
        created_at TEXT NOT NULL,
        PRIMARY KEY (network, operation_id)
      );
    `;
const migrations = [
      "ALTER TABLE users ADD COLUMN username TEXT",
      "CREATE UNIQUE INDEX IF NOT EXISTS payeven_usernames ON users(username)",
      "ALTER TABLE vaults ADD COLUMN bob_memory_json TEXT",
      "CREATE INDEX IF NOT EXISTS ledger_vault_activity ON ledger_transactions(vault_id, created_at)",
      "ALTER TABLE vaults ADD COLUMN bob_autopilot_json TEXT",
      "ALTER TABLE users ADD COLUMN email_verified_at TEXT",
      "ALTER TABLE sub_cards ADD COLUMN is_free_trial INTEGER NOT NULL DEFAULT 0",
      "ALTER TABLE sub_cards ADD COLUMN trial_days_total INTEGER",
      "ALTER TABLE sub_cards ADD COLUMN trial_days_remaining INTEGER",
      "ALTER TABLE sub_cards ADD COLUMN cancellation_memo TEXT",
      "ALTER TABLE sub_cards ADD COLUMN allowed_merchants_json TEXT",
      "ALTER TABLE users ADD COLUMN pin_hash TEXT",
      "ALTER TABLE users ADD COLUMN pin_salt TEXT",
      "ALTER TABLE users ADD COLUMN pin_timeout_minutes INTEGER NOT NULL DEFAULT 15",
      "ALTER TABLE sessions ADD COLUMN pin_active_at INTEGER",
      "ALTER TABLE users ADD COLUMN pin_failures INTEGER NOT NULL DEFAULT 0",
      "ALTER TABLE users ADD COLUMN pin_blocked_until INTEGER NOT NULL DEFAULT 0",
      "ALTER TABLE users ADD COLUMN supabase_user_id TEXT",
      "CREATE UNIQUE INDEX IF NOT EXISTS users_supabase_identity ON users(supabase_user_id)",
      "ALTER TABLE vaults ADD COLUMN autopilot_reserve_kobo INTEGER NOT NULL DEFAULT 0",
      "CREATE INDEX IF NOT EXISTS autopilot_exec_vault_cycle ON autopilot_executions(vault_id, cycle_key)",
      "CREATE INDEX IF NOT EXISTS emergency_pauses_vault_task ON emergency_pauses(vault_id, task_id, resumed_at)",
      "CREATE INDEX IF NOT EXISTS weekly_report_deliveries_retry ON weekly_report_deliveries(status, next_retry_at)",
      "CREATE INDEX IF NOT EXISTS stored_receipts_vault ON stored_receipts(vault_id, created_at)",
      "CREATE INDEX IF NOT EXISTS stellar_allowances_vault ON stellar_allowances(vault_id, updated_at)",
      "CREATE INDEX IF NOT EXISTS stellar_allowance_events_vault ON stellar_allowance_events(vault_id, updated_at)",
      "CREATE INDEX IF NOT EXISTS projects_vault ON projects(vault_id, updated_at)",
      "CREATE INDEX IF NOT EXISTS project_collaborators_project ON project_collaborators(vault_id, project_id)",
      "CREATE INDEX IF NOT EXISTS project_allocations_project ON project_allocations(vault_id, project_id, created_at)",
      "CREATE UNIQUE INDEX IF NOT EXISTS project_allocations_idemp ON project_allocations(vault_id, idempotency_key)",
      "CREATE INDEX IF NOT EXISTS payout_drafts_project ON payout_drafts(vault_id, project_id, updated_at)",
      "CREATE INDEX IF NOT EXISTS payout_draft_recipients_draft ON payout_draft_recipients(draft_id, position)",
      "CREATE INDEX IF NOT EXISTS bob_preferences_vault ON bob_preferences(vault_id, project_id, pref_key)",
      "ALTER TABLE project_collaborators ADD COLUMN verified_at TEXT",
      "UPDATE project_collaborators SET verified = 0 WHERE verified = 1 AND (verified_at IS NULL OR TRIM(verified_at) = '')",
      "ALTER TABLE project_chat_context ADD COLUMN pending_request_json TEXT",
      "CREATE INDEX IF NOT EXISTS payout_attempts_draft ON payout_attempts(vault_id, draft_id, created_at)",
      "CREATE INDEX IF NOT EXISTS payout_attempts_hash ON payout_attempts(expected_tx_hash)",
      "CREATE INDEX IF NOT EXISTS project_invoices_project ON project_invoices(vault_id, project_id, created_at)",
];

class ExistingDatabase {
  constructor(readonly db: DatabaseQueries, readonly close: () => void | Promise<void>) {}

  public generateId(prefix: string): string {
    return `${prefix}_${crypto.randomBytes(6).toString("hex")}`;
  }
}

export class PayFairDatabase extends ExistingDatabase {
  constructor(dbFilePath: string) {
    if (dbFilePath !== ":memory:") fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });
    const db = new DatabaseSync(dbFilePath);
    db.exec("PRAGMA foreign_keys = ON");
    db.exec(tablesSql);
    for (const sql of migrations) {
      try {
        db.exec(sql);
      } catch (error) {
        if (!(error instanceof Error) || !error.message.includes("duplicate column name")) throw error;
      }
    }
    super(sqliteQueries(db), () => db.close());
  }

  static async postgres(url: string, manageSchema = true): Promise<PayFairDatabase> {
    const postgresTables = tablesSql.replace(/\bREAL\b/g, "DOUBLE PRECISION")
      .replace(/(expires_at|resend_after|allocated_kobo|max_amount_kobo|amount_kobo|released_kobo) INTEGER/g, "$1 BIGINT");
    const postgresMigrations = migrations.map((sql) => sql.replace("ADD COLUMN ", "ADD COLUMN IF NOT EXISTS ")
      .replace(/(pin_active_at|pin_blocked_until|autopilot_reserve_kobo) INTEGER/g, "$1 BIGINT"));
    const { queries, close } = await connectPostgres(url, manageSchema ? [postgresTables, ...postgresMigrations].join(";\n") : null);
    return new ExistingDatabase(queries, close);
  }
}
