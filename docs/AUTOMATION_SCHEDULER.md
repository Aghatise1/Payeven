# PayEven Automation Scheduler (Sleeping-API Guide)

PayEven runs two periodic automation tasks:
1. **Financial Autopilot (`runDueBills`)** — executes due simulated bills that have an active, non-expired, non-stale per-bill authorisation (honouring Ask First, spending caps, protected reserves, and idempotency keys).
2. **Weekly Bob Report (`runDueReports`)** — delivers opt-in weekly email digests to verified email addresses in each user's configured IANA time zone, with duplicate prevention, retry backoff on temporary mail failures, and same-week catch-up for missed runs.

When the API process is continuously awake, `apps/api/src/index.ts` runs both tasks every 15 minutes in-process. On platforms where the API sleeps when idle (for example, Render free/starter web services), configure an **external scheduler** to wake the API and invoke the idempotent tick endpoint.

## Required Environment Variables

Set these on the API service:
- `AUTOMATION_CRON_SECRET`: a high-entropy secret (at least 16 characters, recommended 32+ random hex bytes). If unset, `POST /api/internal/automation/tick` returns `503`.
- `NEXT_PUBLIC_SITE_URL`: public web URL used for authenticated report links (e.g. `https://payeven.app`).
- `PUBLIC_API_URL`: public API URL used for signed one-click unsubscribe links (e.g. `https://api.payeven.app`).
- `RESEND_API_KEY` and `EMAIL_FROM`: required in production for outbound Weekly Bob Report emails.

## Endpoint

```http
POST /api/internal/automation/tick
Authorization: Bearer <AUTOMATION_CRON_SECRET>
```

### Properties
- **Safe to call repeatedly:** Both `autopilot_executions` (`UNIQUE(vault_id, task_id, cycle_key)`) and `weekly_report_deliveries` (`UNIQUE(vault_id, week_key)`) enforce database-level idempotency under row locks.
- **Handles sleeping APIs & missed runs:** If the API slept past a user's Monday 08:00 local slot, the next tick later in the same ISO week delivers that week's report once. Temporary mail errors are marked `RETRY_PENDING` and retried after 5m, 15m, and 60m backoff intervals (up to 4 total attempts).

## Example 1: Render Cron Job (Recommended)

Create a Render Cron Job scheduled every 15 minutes (`*/15 * * * *`):

```bash
curl --fail --silent --show-error --max-time 60 \
  -X POST "https://<your-api-host>/api/internal/automation/tick" \
  -H "Authorization: Bearer ${AUTOMATION_CRON_SECRET}"
```

## Example 2: GitHub Actions Scheduled Workflow

```yaml
name: PayEven Automation Tick
on:
  schedule:
    - cron: "*/15 * * * *"
  workflow_dispatch:

jobs:
  tick:
    runs-on: ubuntu-latest
    steps:
      - name: Wake API and run automation tick
        run: |
          curl --fail --silent --show-error --max-time 60 \
            -X POST "${{ secrets.PAYEVEN_API_URL }}/api/internal/automation/tick" \
            -H "Authorization: Bearer ${{ secrets.AUTOMATION_CRON_SECRET }}"
```

## Additive Database Migrations Required

The API applies these additive migrations automatically when `PAYEVEN_DATABASE_MANAGE_SCHEMA !== "false"` (both SQLite and PostgreSQL):
- `ALTER TABLE vaults ADD COLUMN autopilot_reserve_kobo INTEGER NOT NULL DEFAULT 0` (`BIGINT` on Postgres)
- `CREATE TABLE IF NOT EXISTS autopilot_allocations (...)`
- `CREATE TABLE IF NOT EXISTS autopilot_authorisations (...)`
- `CREATE TABLE IF NOT EXISTS autopilot_executions (...)`
- `CREATE TABLE IF NOT EXISTS emergency_pauses (...)`
- `CREATE TABLE IF NOT EXISTS weekly_report_settings (...)`
- `CREATE TABLE IF NOT EXISTS weekly_report_deliveries (...)`
- Indexes: `autopilot_exec_vault_cycle`, `emergency_pauses_vault_task`, `weekly_report_deliveries_retry`
