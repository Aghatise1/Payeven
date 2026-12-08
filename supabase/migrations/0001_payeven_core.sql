-- PayEven Core Schema (Versioned Migration 0001)
-- Target: Supabase Postgres with strict Row-Level Security (RLS) scoped to auth.uid()

create extension if not exists pgcrypto;

-- 1. User Profiles & Security Preferences
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  email text not null unique,
  timezone text not null default 'Africa/Lagos',
  passkey_enrolled boolean not null default false,
  passkey_skipped_at timestamptz,
  app_pin_hash text,
  pin_required_actions text[] not null default array[]::text[],
  autonomy_mode text not null default 'ASK_FIRST' check (autonomy_mode in ('ASK_FIRST', 'TURBO')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Explicit Linked Wallets (users may have 0, 1, or more wallets — none auto-provisioned on signup)
create table if not exists public.linked_wallets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  label text not null default 'Primary Stellar Wallet',
  network text not null default 'STELLAR_TESTNET' check (network in ('STELLAR_TESTNET', 'STELLAR_MAINNET')),
  wallet_kind text not null check (wallet_kind in ('MANAGED_TESTNET', 'EXTERNAL_FREIGHTER')),
  public_address text not null,
  is_primary boolean not null default false,
  ownership_verified boolean not null default false,
  verified_signature text,
  funding_state text not null default 'UNFUNDED' check (funding_state in ('UNFUNDED', 'FUNDING', 'FUNDED', 'FAILED')),
  created_at timestamptz not null default now(),
  unique (user_id, network, public_address)
);

-- 3. Budget Categories & User-Controlled Priorities
create table if not exists public.budget_categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  priority_rank integer not null default 100,
  monthly_target_ngn numeric(14, 2) not null default 0 check (monthly_target_ngn >= 0),
  allocated_ngn numeric(14, 2) not null default 0 check (allocated_ngn >= 0),
  created_at timestamptz not null default now(),
  unique (user_id, name)
);

-- 4. Prepaid Virtual Debit Cards & Multi-Merchant Allowlist
create table if not exists public.virtual_cards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  budget_category_id uuid references public.budget_categories(id) on delete set null,
  slot_index smallint not null check (slot_index between 1 and 10),
  label text not null,
  card_type text not null default 'PREPAID_DEBIT' check (card_type = 'PREPAID_DEBIT'),
  network text not null default 'VERVE' check (network in ('VERVE', 'MASTERCARD', 'VISA', 'AMEX')),
  provider text not null default 'SANDBOX',
  provider_card_ref text,
  masked_pan text not null,
  last4 char(4) not null,
  expiry text not null,
  monthly_limit_ngn numeric(14, 2) not null check (monthly_limit_ngn >= 0),
  allocated_balance_ngn numeric(14, 2) not null default 0 check (allocated_balance_ngn >= 0),
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'AT_RISK', 'FROZEN', 'CLOSED')),
  inactivity_threshold_days smallint not null default 14,
  is_free_trial boolean not null default false,
  trial_ends_at date,
  auto_sweep_enabled boolean not null default true,
  cancellation_memo text,
  created_at timestamptz not null default now(),
  unique (user_id, slot_index)
);

create table if not exists public.card_allowed_merchants (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.virtual_cards(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  merchant_name text not null,
  issuer_enforcement text not null default 'APP_LOCAL' check (issuer_enforcement in ('APP_LOCAL', 'ISSUER_MCC', 'ISSUER_MID')),
  created_at timestamptz not null default now(),
  unique (card_id, merchant_name)
);

-- 5. Bills & Beneficiaries (strict separation between NGN bank rail and Stellar rail)
create table if not exists public.bills (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  budget_category_id uuid references public.budget_categories(id) on delete set null,
  linked_card_id uuid references public.virtual_cards(id) on delete set null,
  title text not null,
  rail text not null default 'NGN_BANK' check (rail in ('NGN_BANK', 'STELLAR_TESTNET', 'STELLAR_MAINNET', 'VIRTUAL_CARD')),
  asset text not null default 'NGN' check (asset in ('NGN', 'XLM', 'USDC')),
  cadence text not null default 'MONTHLY' check (cadence in ('ONE_TIME', 'WEEKLY', 'MONTHLY')),
  due_day smallint check (due_day between 1 and 31),
  next_due_date date not null,
  total_amount numeric(18, 6) not null check (total_amount > 0),
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'PAUSED', 'COMPLETED')),
  created_at timestamptz not null default now()
);

create table if not exists public.bill_beneficiaries (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null references public.bills(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  destination text not null,
  bank_code text,
  amount numeric(18, 6) not null check (amount > 0),
  note text,
  created_at timestamptz not null default now()
);

-- 6. Approvals & Turbo Policy Authorisations
create table if not exists public.approvals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  action_type text not null,
  title text not null,
  reasoning text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'PENDING_APPROVAL' check (status in ('PENDING_APPROVAL', 'APPROVED', 'AUTO_EXECUTED', 'REJECTED', 'EXPIRED')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table if not exists public.turbo_authorisations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  signer_name text not null,
  allowed_action_types text[] not null,
  max_per_tx_ngn numeric(14, 2) not null,
  max_monthly_ngn numeric(14, 2) not null,
  agreement_hash text not null,
  stellar_tx_hash text,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

-- 7. Cloud Payout Schedules & Idempotent Attempts
create table if not exists public.payout_schedules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  bill_id uuid not null references public.bills(id) on delete cascade,
  next_run_at timestamptz not null,
  autonomy_required text not null default 'ASK_FIRST' check (autonomy_required in ('ASK_FIRST', 'TURBO')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.payout_attempts (
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid references public.payout_schedules(id) on delete set null,
  bill_id uuid references public.bills(id) on delete set null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  idempotency_key text not null unique,
  rail text not null,
  asset text not null,
  amount numeric(18, 6) not null,
  status text not null check (status in ('PENDING', 'SUBMITTED', 'SETTLED', 'FAILED', 'SHORTFALL')),
  external_tx_ref text,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 8. Ledger Entries & Real Chronological Activity Events
create table if not exists public.ledger_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null,
  rail text not null default 'INTERNAL',
  asset text not null default 'NGN',
  amount numeric(18, 6) not null,
  title text not null,
  status text not null check (status in ('SETTLED', 'PENDING', 'BLOCKED', 'FAILED', 'SIMULATED')),
  external_tx_hash text,
  explorer_url text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.activity_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  event_type text not null,
  title text not null,
  outcome text not null,
  related_entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- 9. Notifications, Preferences & Launch Entitlements
create table if not exists public.notification_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  email_approvals boolean not null default true,
  email_due_bills boolean not null default true,
  email_shortfalls boolean not null default true,
  email_receipts boolean not null default true,
  email_security boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  dedupe_key text unique,
  channel text not null check (channel in ('IN_APP', 'EMAIL')),
  category text not null,
  title text not null,
  body text not null,
  delivery_status text not null default 'QUEUED' check (delivery_status in ('QUEUED', 'SENT', 'DELIVERED', 'FAILED', 'READ')),
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.entitlements (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  plan_code text not null default 'LAUNCH_FREE',
  ai_card_creation boolean not null default true,
  auto_scheduled_payments boolean not null default true,
  auto_budget_rebalancing boolean not null default true,
  max_virtual_cards smallint not null default 10,
  updated_at timestamptz not null default now()
);

-- 10. Bob Conversations
create table if not exists public.bob_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null default 'New conversation',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.bob_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.bob_conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  request_id text,
  draft_json jsonb,
  created_at timestamptz not null default now()
);

-- Enable strict Row-Level Security (RLS) on every user table
alter table public.profiles enable row level security;
alter table public.linked_wallets enable row level security;
alter table public.budget_categories enable row level security;
alter table public.virtual_cards enable row level security;
alter table public.card_allowed_merchants enable row level security;
alter table public.bills enable row level security;
alter table public.bill_beneficiaries enable row level security;
alter table public.approvals enable row level security;
alter table public.turbo_authorisations enable row level security;
alter table public.payout_schedules enable row level security;
alter table public.payout_attempts enable row level security;
alter table public.ledger_entries enable row level security;
alter table public.activity_events enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.notifications enable row level security;
alter table public.entitlements enable row level security;
alter table public.bob_conversations enable row level security;
alter table public.bob_messages enable row level security;

-- Owner-only RLS policies
create policy "profiles_owner_all" on public.profiles
  for all using (auth.uid() = id) with check (auth.uid() = id);

create policy "linked_wallets_owner_all" on public.linked_wallets
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "budget_categories_owner_all" on public.budget_categories
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "virtual_cards_owner_all" on public.virtual_cards
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "card_allowed_merchants_owner_all" on public.card_allowed_merchants
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "bills_owner_all" on public.bills
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "bill_beneficiaries_owner_all" on public.bill_beneficiaries
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "approvals_owner_all" on public.approvals
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "turbo_authorisations_owner_all" on public.turbo_authorisations
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "payout_schedules_owner_all" on public.payout_schedules
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "payout_attempts_owner_all" on public.payout_attempts
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "ledger_entries_owner_all" on public.ledger_entries
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "activity_events_owner_all" on public.activity_events
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "notification_preferences_owner_all" on public.notification_preferences
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "notifications_owner_all" on public.notifications
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "entitlements_owner_all" on public.entitlements
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "bob_conversations_owner_all" on public.bob_conversations
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "bob_messages_owner_all" on public.bob_messages
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
