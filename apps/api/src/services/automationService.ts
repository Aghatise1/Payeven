import crypto from "node:crypto";
import type {
  AgentTask,
  AutopilotAllocation,
  AutopilotAuthorisation,
  AutopilotAuthorisationStatus,
  AutopilotState,
  EmergencyBillItem,
  EmergencyModePreview,
  TaskRecipient,
  TaskSchedule,
  TurboPolicy,
} from "@payfair/shared";
import type { PayFairDatabase, VaultRow } from "../db/database.js";
import type { StorageProvider } from "../providers/storage.js";
import { allocate, readPriorities } from "./bobMoneyTools.js";

const ESSENTIAL_RE =
  /\b(?:rent|mortgage|utilities|utility|electricity|power|gas|food|groceries|wi[ -]?fi|internet|water|medicine|medical|health|school|tuition|transport|insurance)\b/i;

export const EMERGENCY_DISCLAIMER =
  "Emergency Mode pauses only selected PayEven schedules and releases their simulated allocations back to your available balance. PayEven does not cancel external merchant subscriptions.";

export function isEssentialTask(
  task: Pick<AgentTask, "title" | "tag" | "id">,
  priorityIds: readonly string[] = [],
): boolean {
  return priorityIds.includes(task.id) || ESSENTIAL_RE.test(`${task.title} ${task.tag}`);
}

export function recipientFingerprint(
  schedule: TaskSchedule,
  recipients: TaskRecipient[],
): string {
  const canonical = recipients.map((r) => ({
    name: r.name.trim(),
    identifier: (r.stellarAddress || r.identifier).trim(),
    amountKobo: Math.round(r.amountNgn * 100),
  }));
  return crypto
    .createHash("sha256")
    .update(JSON.stringify({ schedule, recipients: canonical }))
    .digest("hex");
}

export function summarizeRecipients(recipients: TaskRecipient[]): string {
  return recipients
    .map((r) => {
      const id = (r.stellarAddress || r.identifier).trim();
      const tail = id.length > 4 ? `•••• ${id.slice(-4)}` : "••••";
      return `${r.name.trim()} (${tail}) · ₦${r.amountNgn.toLocaleString("en-NG")}`;
    })
    .join("; ");
}

/** ISO week key in UTC, e.g. 2026-W50 */
export function isoWeekKeyUtc(ms: number): string {
  const d = new Date(ms);
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((target.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${target.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

export function cycleKeyForSchedule(schedule: TaskSchedule, nowMs: number): string | null {
  const d = new Date(nowMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  if (schedule === "MONTHLY_1ST" || schedule === "MONTHLY_28TH") return `${y}-${m}`;
  if (schedule === "WEEKLY") return isoWeekKeyUtc(nowMs);
  if (schedule === "ONE_TIME") return "ONE_TIME";
  return null;
}

export function nextFutureCycleKey(schedule: TaskSchedule, nowMs: number): string | null {
  const d = new Date(nowMs);
  if (schedule === "MONTHLY_1ST" || schedule === "MONTHLY_28TH") {
    const nextMonth = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
    return `${nextMonth.getUTCFullYear()}-${String(nextMonth.getUTCMonth() + 1).padStart(2, "0")}`;
  }
  if (schedule === "WEEKLY") {
    return isoWeekKeyUtc(nowMs + 7 * 86_400_000);
  }
  if (schedule === "ONE_TIME") return "ONE_TIME";
  return null;
}

export function isScheduleDue(
  schedule: TaskSchedule,
  nowMs: number,
  lastRunAt: string | null,
): boolean {
  const d = new Date(nowMs);
  if (schedule === "MONTHLY_1ST") return d.getUTCDate() >= 1;
  if (schedule === "MONTHLY_28TH") return d.getUTCDate() >= 28;
  if (schedule === "WEEKLY") {
    if (!lastRunAt) return true;
    return nowMs - Date.parse(lastRunAt) >= 7 * 86_400_000;
  }
  if (schedule === "ONE_TIME") return !lastRunAt;
  return false;
}

interface RawAuthRow {
  id: string;
  vault_id: string;
  task_id: string;
  max_amount_kobo: number;
  recurrence: string;
  recipient_fingerprint: string;
  recipient_summary: string;
  expires_at: string;
  status: string;
  approved_at: string;
  revoked_at: string | null;
  revoked_reason: string | null;
}

interface RawTaskRow {
  id: string;
  vault_id: string;
  title: string;
  tag: string;
  task_type: string;
  linked_card_id: string | null;
  schedule: string;
  recipients_json: string;
  total_amount_ngn: number;
  status: string;
  last_run_at: string | null;
  last_tx_hash: string | null;
  created_at: string;
}

export interface AutopilotRunOutcome {
  taskId: string;
  title: string;
  status:
    | "EXECUTED"
    | "QUEUED_ASK_FIRST"
    | "SKIPPED_DUPLICATE"
    | "SKIPPED_NO_AUTH"
    | "SKIPPED_EXPIRED"
    | "SKIPPED_NEEDS_REAPPROVAL"
    | "SKIPPED_CAP_EXCEEDED"
    | "SKIPPED_INSUFFICIENT_FUNDS"
    | "SKIPPED_NOT_DUE"
    | "SKIPPED_RESUMED_WAIT";
  amountNgn: number;
  cycleKey: string | null;
  receiptUrl?: string | null;
  ledgerTxId?: string | null;
}

export class AutomationService {
  constructor(
    private readonly db: PayFairDatabase,
    private readonly storage: StorageProvider,
    private readonly clock: () => number = () => Date.now(),
  ) {}

  private mapTaskRow(row: RawTaskRow): AgentTask {
    return {
      id: String(row.id),
      vaultId: String(row.vault_id),
      title: String(row.title),
      tag: String(row.tag),
      taskType: String(row.task_type) as AgentTask["taskType"],
      linkedCardId: row.linked_card_id ? String(row.linked_card_id) : null,
      schedule: String(row.schedule) as TaskSchedule,
      recipients: JSON.parse(String(row.recipients_json)) as TaskRecipient[],
      totalAmountNgn: Number(row.total_amount_ngn),
      status: String(row.status) as AgentTask["status"],
      lastRunAt: row.last_run_at ? String(row.last_run_at) : null,
      lastTxHash: row.last_tx_hash ? String(row.last_tx_hash) : null,
      createdAt: String(row.created_at),
    };
  }

  private async listVaultTasks(vaultId: string): Promise<AgentTask[]> {
    const rows = (await this.db.db
      .prepare("SELECT * FROM agent_tasks WHERE vault_id = ? ORDER BY created_at DESC")
      .all(vaultId)) as unknown as RawTaskRow[];
    return rows.map((r) => this.mapTaskRow(r));
  }

  private async getVaultOrThrow(vaultId: string): Promise<VaultRow> {
    const row = (await this.db.db
      .prepare("SELECT * FROM vaults WHERE id = ?")
      .get(vaultId)) as unknown as VaultRow | undefined;
    if (!row) throw new Error("Vault not found.");
    return row;
  }

  private evaluateAuthStatus(
    authRow: RawAuthRow,
    task: AgentTask | undefined,
    nowMs: number,
  ): AutopilotAuthorisationStatus {
    if (authRow.status === "REVOKED") return "REVOKED";
    if (!task) return "REVOKED";
    if (Date.parse(authRow.expires_at) <= nowMs) return "EXPIRED";
    const currentFp = recipientFingerprint(task.schedule, task.recipients);
    const taskKobo = Math.round(task.totalAmountNgn * 100);
    if (
      authRow.status === "NEEDS_REAPPROVAL" ||
      authRow.recipient_fingerprint !== currentFp ||
      authRow.recurrence !== task.schedule ||
      taskKobo > Number(authRow.max_amount_kobo)
    ) {
      return "NEEDS_REAPPROVAL";
    }
    return "ACTIVE";
  }

  public async getAutopilotState(vaultId: string, nowMs = this.clock()): Promise<AutopilotState> {
    const vault = await this.getVaultOrThrow(vaultId);
    const tasks = await this.listVaultTasks(vaultId);
    const taskMap = new Map(tasks.map((t) => [t.id, t]));

    const allocRows = (await this.db.db
      .prepare("SELECT task_id, allocated_kobo, updated_at FROM autopilot_allocations WHERE vault_id = ?")
      .all(vaultId)) as Array<{ task_id: string; allocated_kobo: number; updated_at: string }>;

    const allocations: AutopilotAllocation[] = allocRows
      .filter((r) => Number(r.allocated_kobo) > 0 && taskMap.has(String(r.task_id)))
      .map((r) => {
        const kobo = Math.round(Number(r.allocated_kobo));
        return {
          taskId: String(r.task_id),
          allocatedKobo: kobo,
          allocatedNgn: kobo / 100,
          updatedAt: String(r.updated_at),
        };
      });

    const authRows = (await this.db.db
      .prepare("SELECT * FROM autopilot_authorisations WHERE vault_id = ? ORDER BY approved_at DESC")
      .all(vaultId)) as unknown as RawAuthRow[];

    const authorisations: AutopilotAuthorisation[] = authRows.map((row) => {
      const task = taskMap.get(String(row.task_id));
      const status = this.evaluateAuthStatus(row, task, nowMs);
      return {
        id: String(row.id),
        taskId: String(row.task_id),
        maxAmountNgn: Math.round(Number(row.max_amount_kobo)) / 100,
        recurrence: String(row.recurrence) as TaskSchedule,
        recipientSummary: String(row.recipient_summary),
        expiresAt: String(row.expires_at),
        status,
        approvedAt: String(row.approved_at),
        revokedAt: row.revoked_at ? String(row.revoked_at) : null,
        revokedReason: row.revoked_reason ? String(row.revoked_reason) : null,
      };
    });

    const reserveKobo = Math.max(0, Math.round(Number(vault.autopilot_reserve_kobo ?? 0)));
    const allocatedTotalKobo = allocations.reduce((sum, a) => sum + a.allocatedKobo, 0);

    return {
      reserveKobo,
      reserveNgn: reserveKobo / 100,
      allocatedTotalKobo,
      allocatedTotalNgn: allocatedTotalKobo / 100,
      allocations,
      authorisations,
    };
  }

  /**
   * Persists simulated fund allocations and protected reserve with strict kobo conservation:
   * main_balance_ngn + reserve + sum(allocations) remains invariant.
   */
  public async persistAllocations(
    vaultId: string,
    input: {
      reserveNgn?: number;
      allocations: Array<{ taskId: string; amountNgn: number }>;
    },
    nowMs = this.clock(),
  ): Promise<AutopilotState> {
    const nowIso = new Date(nowMs).toISOString();

    await this.db.db.transaction(async () => {
      await this.db.db.lockRow("vaults", vaultId);
      const vault = await this.getVaultOrThrow(vaultId);
      const tasks = await this.listVaultTasks(vaultId);
      const activeTaskMap = new Map(
        tasks.filter((t) => t.status === "ACTIVE" && t.schedule !== "MANUAL").map((t) => [t.id, t]),
      );

      const seen = new Set<string>();
      const targetAllocs = new Map<string, number>();
      for (const item of input.allocations) {
        if (seen.has(item.taskId)) throw new Error("Duplicate bill allocation entry.");
        seen.add(item.taskId);
        if (!Number.isFinite(item.amountNgn) || item.amountNgn < 0) {
          throw new Error("Allocation amounts must be zero or positive.");
        }
        const kobo = Math.round(item.amountNgn * 100);
        if (kobo > 0 && !activeTaskMap.has(item.taskId)) {
          throw new Error("Only active scheduled bills in your account can receive allocations.");
        }
        targetAllocs.set(item.taskId, kobo);
      }

      const existingAllocRows = (await this.db.db
        .prepare("SELECT task_id, allocated_kobo FROM autopilot_allocations WHERE vault_id = ?")
        .all(vaultId)) as Array<{ task_id: string; allocated_kobo: number }>;

      const currentAllocTotalKobo = existingAllocRows.reduce(
        (sum, r) => sum + Math.max(0, Math.round(Number(r.allocated_kobo))),
        0,
      );
      const currentReserveKobo = Math.max(0, Math.round(Number(vault.autopilot_reserve_kobo ?? 0)));
      const currentMainKobo = Math.round(Number(vault.main_balance_ngn) * 100);
      const totalPoolKobo = currentMainKobo + currentReserveKobo + currentAllocTotalKobo;

      const targetReserveKobo =
        input.reserveNgn === undefined
          ? currentReserveKobo
          : Math.round(input.reserveNgn * 100);
      if (!Number.isSafeInteger(targetReserveKobo) || targetReserveKobo < 0) {
        throw new Error("Protected reserve must be zero or positive.");
      }

      // Preserve existing allocations for tasks not mentioned in input if they are still active,
      // unless explicitly set to 0.
      const mergedAllocs = new Map<string, number>();
      for (const row of existingAllocRows) {
        const tid = String(row.task_id);
        const kobo = Math.max(0, Math.round(Number(row.allocated_kobo)));
        if (kobo > 0 && activeTaskMap.has(tid)) mergedAllocs.set(tid, kobo);
      }
      for (const [tid, kobo] of targetAllocs) {
        if (kobo === 0) mergedAllocs.delete(tid);
        else mergedAllocs.set(tid, kobo);
      }

      const targetAllocTotalKobo = [...mergedAllocs.values()].reduce((s, n) => s + n, 0);
      if (targetReserveKobo + targetAllocTotalKobo > totalPoolKobo) {
        throw new Error(
          `Insufficient simulated funds. Available pool is ₦${(totalPoolKobo / 100).toLocaleString("en-NG")}.`,
        );
      }

      const newMainKobo = totalPoolKobo - targetReserveKobo - targetAllocTotalKobo;

      await this.db.db
        .prepare("UPDATE vaults SET main_balance_ngn = ?, autopilot_reserve_kobo = ? WHERE id = ?")
        .run(newMainKobo / 100, targetReserveKobo, vaultId);

      await this.db.db.prepare("DELETE FROM autopilot_allocations WHERE vault_id = ?").run(vaultId);
      for (const [taskId, kobo] of mergedAllocs) {
        await this.db.db
          .prepare(
            `INSERT INTO autopilot_allocations (id, vault_id, task_id, allocated_kobo, updated_at)
             VALUES (?, ?, ?, ?, ?)`,
          )
          .run(this.db.generateId("alloc"), vaultId, taskId, kobo, nowIso);
      }

      const netReservedBefore = currentReserveKobo + currentAllocTotalKobo;
      const netReservedAfter = targetReserveKobo + targetAllocTotalKobo;
      const deltaKobo = netReservedAfter - netReservedBefore;
      if (deltaKobo !== 0) {
        const isAllocating = deltaKobo > 0;
        await this.db.db
          .prepare(
            `INSERT INTO ledger_transactions (
              id, vault_id, kind, title, amount_ngn, amount_xlm, tag, status,
              stellar_tx_hash, stellar_explorer_url, metadata_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            this.db.generateId("tx"),
            vaultId,
            isAllocating ? "AUTOPILOT_ALLOCATE" : "AUTOPILOT_RELEASE",
            isAllocating
              ? `Autopilot reserved ₦${(deltaKobo / 100).toLocaleString("en-NG")} for scheduled bills & reserve`
              : `Autopilot released ₦${(Math.abs(deltaKobo) / 100).toLocaleString("en-NG")} back to available balance`,
            Math.abs(deltaKobo) / 100,
            0,
            "Autopilot",
            "SIMULATED",
            null,
            null,
            JSON.stringify({
              reserveNgn: targetReserveKobo / 100,
              allocatedTotalNgn: targetAllocTotalKobo / 100,
              availableMainNgn: newMainKobo / 100,
              simulationOnly: true,
            }),
            nowIso,
          );
      }
    });

    return this.getAutopilotState(vaultId, nowMs);
  }

  /**
   * Turns the saved Autopilot priority plan (bob_autopilot_json) into persisted simulated allocations.
   */
  public async applySavedAutopilotPlan(vaultId: string, nowMs = this.clock()): Promise<AutopilotState> {
    const vault = await this.getVaultOrThrow(vaultId);
    const plan = readPriorities(vault.bob_autopilot_json);
    if (!plan) throw new Error("No Autopilot priority plan saved yet.");

    const tasks = await this.listVaultTasks(vaultId);
    const existingAllocRows = (await this.db.db
      .prepare("SELECT allocated_kobo FROM autopilot_allocations WHERE vault_id = ?")
      .all(vaultId)) as Array<{ allocated_kobo: number }>;
    const existingAllocKobo = existingAllocRows.reduce(
      (sum, r) => sum + Math.max(0, Math.round(Number(r.allocated_kobo))),
      0,
    );
    const totalPoolKobo =
      Math.round(Number(vault.main_balance_ngn) * 100) +
      Math.max(0, Math.round(Number(vault.autopilot_reserve_kobo ?? 0))) +
      existingAllocKobo;

    const split = allocate(tasks, totalPoolKobo, plan);
    return this.persistAllocations(
      vaultId,
      {
        reserveNgn: split.buffer / 100,
        allocations: split.rows.map((r) => ({ taskId: r.id, amountNgn: r.assigned / 100 })),
      },
      nowMs,
    );
  }

  /**
   * Grants explicit, revocable authorisation for a single simulated scheduled bill.
   */
  public async authoriseTask(
    vaultId: string,
    taskId: string,
    input: { maxAmountNgn: number; expiresAt: string },
    nowMs = this.clock(),
  ): Promise<AutopilotAuthorisation> {
    const expiresMs = Date.parse(input.expiresAt);
    if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
      throw new Error("Authorisation expiry must be a valid future date.");
    }
    if (expiresMs - nowMs > 366 * 86_400_000) {
      throw new Error("Authorisation expiry cannot exceed 12 months.");
    }
    if (!Number.isFinite(input.maxAmountNgn) || input.maxAmountNgn <= 0) {
      throw new Error("Spending cap must be greater than ₦0.");
    }

    const nowIso = new Date(nowMs).toISOString();
    const maxAmountKobo = Math.round(input.maxAmountNgn * 100);

    await this.db.db.transaction(async () => {
      await this.db.db.lockRow("vaults", vaultId);
      const tasks = await this.listVaultTasks(vaultId);
      const task = tasks.find((t) => t.id === taskId);
      if (!task) throw new Error("Bill not found in this account.");
      if (task.status !== "ACTIVE" || task.schedule === "MANUAL") {
        throw new Error("Only active scheduled bills can be authorised for Autopilot.");
      }
      const taskKobo = Math.round(task.totalAmountNgn * 100);
      if (maxAmountKobo < taskKobo) {
        throw new Error(
          `Spending cap (₦${input.maxAmountNgn.toLocaleString("en-NG")}) must cover the bill amount (₦${task.totalAmountNgn.toLocaleString("en-NG")}).`,
        );
      }

      const fp = recipientFingerprint(task.schedule, task.recipients);
      const summary = summarizeRecipients(task.recipients);

      await this.db.db
        .prepare(
          `INSERT INTO autopilot_authorisations (
            id, vault_id, task_id, max_amount_kobo, recurrence, recipient_fingerprint,
            recipient_summary, expires_at, status, approved_at, revoked_at, revoked_reason
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, NULL, NULL)
          ON CONFLICT(vault_id, task_id) DO UPDATE SET
            max_amount_kobo = excluded.max_amount_kobo,
            recurrence = excluded.recurrence,
            recipient_fingerprint = excluded.recipient_fingerprint,
            recipient_summary = excluded.recipient_summary,
            expires_at = excluded.expires_at,
            status = 'ACTIVE',
            approved_at = excluded.approved_at,
            revoked_at = NULL,
            revoked_reason = NULL`,
        )
        .run(
          this.db.generateId("auth"),
          vaultId,
          taskId,
          maxAmountKobo,
          task.schedule,
          fp,
          summary,
          new Date(expiresMs).toISOString(),
          nowIso,
        );
    });

    const state = await this.getAutopilotState(vaultId, nowMs);
    const created = state.authorisations.find((a) => a.taskId === taskId);
    if (!created) throw new Error("Failed to save authorisation.");
    return created;
  }

  public async revokeAuthorisation(
    vaultId: string,
    taskId: string,
    reason = "Revoked by account holder",
    nowMs = this.clock(),
  ): Promise<void> {
    const nowIso = new Date(nowMs).toISOString();
    await this.db.db.transaction(async () => {
      await this.db.db.lockRow("vaults", vaultId);
      await this.db.db
        .prepare(
          `UPDATE autopilot_authorisations
           SET status = 'REVOKED', revoked_at = ?, revoked_reason = ?
           WHERE vault_id = ? AND task_id = ?`,
        )
        .run(nowIso, reason.slice(0, 140), vaultId, taskId);
    });
  }

  /**
   * Edits a task's material fields (title, schedule, recipients) and invalidates any existing
   * Autopilot authorisation when recipient, amount, or recurrence changes.
   */
  public async updateTaskMaterially(
    vaultId: string,
    taskId: string,
    patch: {
      title?: string;
      schedule?: TaskSchedule;
      recipients?: TaskRecipient[];
    },
    nowMs = this.clock(),
  ): Promise<{ task: AgentTask; reapprovalRequired: boolean }> {
    const nowIso = new Date(nowMs).toISOString();
    let reapprovalRequired = false;

    await this.db.db.transaction(async () => {
      await this.db.db.lockRow("vaults", vaultId);
      const tasks = await this.listVaultTasks(vaultId);
      const existing = tasks.find((t) => t.id === taskId);
      if (!existing) throw new Error("Bill not found in this account.");

      const nextTitle = patch.title?.trim() || existing.title;
      const nextSchedule = patch.schedule ?? existing.schedule;
      const nextRecipients = patch.recipients ?? existing.recipients;
      const nextTotal =
        nextRecipients.reduce((sum, r) => sum + Math.round(r.amountNgn * 100), 0) / 100;

      const oldFp = recipientFingerprint(existing.schedule, existing.recipients);
      const newFp = recipientFingerprint(nextSchedule, nextRecipients);
      const materialChanged = oldFp !== newFp;

      await this.db.db
        .prepare(
          `UPDATE agent_tasks
           SET title = ?, schedule = ?, recipients_json = ?, total_amount_ngn = ?
           WHERE id = ? AND vault_id = ?`,
        )
        .run(nextTitle, nextSchedule, JSON.stringify(nextRecipients), nextTotal, taskId, vaultId);

      if (materialChanged) {
        await this.db.db.prepare("UPDATE agent_proposals SET status = 'REJECTED', resolved_at = ? WHERE vault_id = ? AND task_id = ? AND action_type = 'RUN_TASK' AND status = 'PENDING_APPROVAL'").run(nowIso,vaultId,taskId);
        const res = await this.db.db
          .prepare(
            `UPDATE autopilot_authorisations
             SET status = 'NEEDS_REAPPROVAL', revoked_at = ?, revoked_reason = 'Material bill edit requires fresh approval'
             WHERE vault_id = ? AND task_id = ? AND status = 'ACTIVE'`,
          )
          .run(nowIso, vaultId, taskId);
        reapprovalRequired = res.changes > 0;
      }
    });

    const updated = (await this.listVaultTasks(vaultId)).find((t) => t.id === taskId);
    if (!updated) throw new Error("Bill not found after update.");
    return { task: updated, reapprovalRequired };
  }

  /**
   * Executes due simulated bills for one vault (or all vaults) safely.
   * Concurrency, retries, and restarts are protected by row locks + UNIQUE(vault_id, task_id, cycle_key).
   */
  public async runDueBills(
    targetVaultId?: string,
    nowMs = this.clock(),
  ): Promise<AutopilotRunOutcome[]> {
    const vaultIds: string[] = targetVaultId
      ? [targetVaultId]
      : ((await this.db.db.prepare("SELECT id FROM vaults").all()) as Array<{ id: string }>).map(
          (r) => String(r.id),
        );

    const outcomes: AutopilotRunOutcome[] = [];

    for (const vaultId of vaultIds) {
      const vaultOutcomes = await this.db.db.transaction(async () => {
        await this.db.db.lockRow("vaults", vaultId);
        const vault = await this.getVaultOrThrow(vaultId);
        const tasks = await this.listVaultTasks(vaultId);
        const activeTasks = tasks.filter(
          (t) => t.status === "ACTIVE" && t.schedule !== "MANUAL",
        );

        const turboPolicy: TurboPolicy | null = vault.turbo_policy_json
          ? (JSON.parse(vault.turbo_policy_json) as TurboPolicy)
          : null;

        let mainBalanceKobo = Math.round(Number(vault.main_balance_ngn) * 100);
        const nowIso = new Date(nowMs).toISOString();
        const results: AutopilotRunOutcome[] = [];

        for (const task of activeTasks) {
          const cycleKey = cycleKeyForSchedule(task.schedule, nowMs);
          if (!cycleKey || !isScheduleDue(task.schedule, nowMs, task.lastRunAt)) {
            results.push({
              taskId: task.id,
              title: task.title,
              status: "SKIPPED_NOT_DUE",
              amountNgn: task.totalAmountNgn,
              cycleKey,
            });
            continue;
          }

          // Guard against surprise catch-up charges after Emergency Mode resume.
          const pauseGuard = (await this.db.db
            .prepare(
              `SELECT next_eligible_cycle FROM emergency_pauses
               WHERE vault_id = ? AND task_id = ? AND resumed_at IS NOT NULL
               ORDER BY resumed_at DESC LIMIT 1`,
            )
            .get(vaultId, task.id)) as { next_eligible_cycle?: string | null } | undefined;
          if (
            pauseGuard?.next_eligible_cycle &&
            cycleKey !== "ONE_TIME" &&
            cycleKey < pauseGuard.next_eligible_cycle
          ) {
            results.push({
              taskId: task.id,
              title: task.title,
              status: "SKIPPED_RESUMED_WAIT",
              amountNgn: task.totalAmountNgn,
              cycleKey,
            });
            continue;
          }

          if (task.recipients.some(r=>r.stellarAddress)) {
            results.push({taskId:task.id,title:task.title,status:"SKIPPED_NEEDS_REAPPROVAL",amountNgn:task.totalAmountNgn,cycleKey});
            continue;
          }
          // Idempotency check for concurrent runs / retries / restarts.
          const existingExec = await this.db.db
            .prepare(
              "SELECT id FROM autopilot_executions WHERE vault_id = ? AND task_id = ? AND cycle_key = ?",
            )
            .get(vaultId, task.id, cycleKey);
          const alreadyPaid = task.lastRunAt && cycleKeyForSchedule(task.schedule,Date.parse(task.lastRunAt)) === cycleKey;
          if (existingExec || alreadyPaid) {
            results.push({
              taskId: task.id,
              title: task.title,
              status: "SKIPPED_DUPLICATE",
              amountNgn: task.totalAmountNgn,
              cycleKey,
            });
            continue;
          }

          // Check explicit, revocable authorisation.
          const authRow = (await this.db.db
            .prepare(
              "SELECT * FROM autopilot_authorisations WHERE vault_id = ? AND task_id = ?",
            )
            .get(vaultId, task.id)) as unknown as RawAuthRow | undefined;

          if (!authRow || authRow.status === "REVOKED") {
            results.push({
              taskId: task.id,
              title: task.title,
              status: "SKIPPED_NO_AUTH",
              amountNgn: task.totalAmountNgn,
              cycleKey,
            });
            continue;
          }

          if (Date.parse(authRow.expires_at) <= nowMs) {
            await this.db.db
              .prepare("UPDATE autopilot_authorisations SET status = 'EXPIRED' WHERE id = ?")
              .run(authRow.id);
            results.push({
              taskId: task.id,
              title: task.title,
              status: "SKIPPED_EXPIRED",
              amountNgn: task.totalAmountNgn,
              cycleKey,
            });
            continue;
          }

          const taskAmountKobo = Math.round(task.totalAmountNgn * 100);
          const currentFp = recipientFingerprint(task.schedule, task.recipients);
          if (
            authRow.status === "NEEDS_REAPPROVAL" ||
            authRow.recipient_fingerprint !== currentFp ||
            authRow.recurrence !== task.schedule
          ) {
            await this.db.db
              .prepare(
                "UPDATE autopilot_authorisations SET status = 'NEEDS_REAPPROVAL' WHERE id = ?",
              )
              .run(authRow.id);
            results.push({
              taskId: task.id,
              title: task.title,
              status: "SKIPPED_NEEDS_REAPPROVAL",
              amountNgn: task.totalAmountNgn,
              cycleKey,
            });
            continue;
          }

          if (taskAmountKobo > Math.round(Number(authRow.max_amount_kobo))) {
            results.push({
              taskId: task.id,
              title: task.title,
              status: "SKIPPED_CAP_EXCEEDED",
              amountNgn: task.totalAmountNgn,
              cycleKey,
            });
            continue;
          }

          // Honour Ask First: queue approval proposal instead of auto-debiting.
          // The schedule authorisation cannot grant more authority than the account policy.
          // Read inside the vault lock so earlier payouts in this same tick count too.
          const month = await this.db.db.prepare(
            "SELECT SUM(amount_ngn) AS spent FROM ledger_transactions WHERE vault_id = ? AND kind = 'TASK_BATCH_PAYOUT' AND status IN ('SIMULATED','SETTLED') AND created_at >= ?"
          ).get(vaultId, nowIso.slice(0, 7) + "-01T00:00:00.000Z");
          const withinPolicy = vault.autonomy_mode === "TURBO" &&
            turboPolicy && turboPolicy.killSwitchActive === false &&
            Array.isArray(turboPolicy.allowedTags) && turboPolicy.allowedTags.includes(task.tag) &&
            taskAmountKobo <= Math.round(turboPolicy.maxPerTxNgn * 100) &&
            taskAmountKobo + Math.round(Number(month?.spent ?? 0) * 100) <= Math.round(turboPolicy.maxMonthlyNgn * 100);
          if (!withinPolicy) {
            const pending = await this.db.db
              .prepare(
                "SELECT id FROM agent_proposals WHERE vault_id = ? AND task_id = ? AND action_type = 'RUN_TASK' AND status = 'PENDING_APPROVAL'",
              )
              .get(vaultId, task.id);
            if (!pending) {
              await this.db.db
                .prepare(
                  `INSERT INTO agent_proposals (
                    id, vault_id, action_type, title, reasoning, card_id, task_id,
                    amount_ngn, projected_annual_yield_ngn, status, stellar_tx_hash,
                    created_at, resolved_at
                  ) VALUES (?, ?, 'RUN_TASK', ?, ?, ?, ?, ?, 0, 'PENDING_APPROVAL', NULL, ?, NULL)`,
                )
                .run(
                  this.db.generateId("prop"),
                  vaultId,
                  `₦${task.totalAmountNgn.toLocaleString("en-NG")} · "${task.title}" (Autopilot due · ${cycleKey})`,
                  `Ask First is enabled. Approve to execute this simulated bill.\n${summarizeRecipients(task.recipients)}`,
                  task.linkedCardId,
                  task.id,
                  task.totalAmountNgn,
                  nowIso,
                );
            }
            results.push({
              taskId: task.id,
              title: task.title,
              status: "QUEUED_ASK_FIRST",
              amountNgn: task.totalAmountNgn,
              cycleKey,
            });
            continue;
          }

          // Check available funds: task's persisted allocation + unallocated main balance.
          // Protected reserve (autopilot_reserve_kobo) is NEVER touched!
          const allocRow = (await this.db.db
            .prepare(
              "SELECT id, allocated_kobo FROM autopilot_allocations WHERE vault_id = ? AND task_id = ?",
            )
            .get(vaultId, task.id)) as { id: string; allocated_kobo: number } | undefined;
          const allocatedKobo = Math.max(0, Math.round(Number(allocRow?.allocated_kobo ?? 0)));

          if (allocatedKobo + mainBalanceKobo < taskAmountKobo) {
            results.push({
              taskId: task.id,
              title: task.title,
              status: "SKIPPED_INSUFFICIENT_FUNDS",
              amountNgn: task.totalAmountNgn,
              cycleKey,
            });
            continue;
          }

          const fromAllocKobo = Math.min(allocatedKobo, taskAmountKobo);
          const fromMainKobo = taskAmountKobo - fromAllocKobo;
          const remainingAllocKobo = allocatedKobo - fromAllocKobo;
          mainBalanceKobo -= fromMainKobo;

          const execId = this.db.generateId("autoexec");
          // A queued Ask First approval must not survive a later automatic payment.
          await this.db.db.prepare("UPDATE agent_proposals SET status = 'REJECTED', resolved_at = ? WHERE vault_id = ? AND task_id = ? AND action_type = 'RUN_TASK' AND status = 'PENDING_APPROVAL'").run(nowIso,vaultId,task.id);
          const ledgerTxId = this.db.generateId("tx");

          // Write execution lock row FIRST (enforced by UNIQUE(vault_id, task_id, cycle_key)).
          await this.db.db
            .prepare(
              `INSERT INTO autopilot_executions (
                id, vault_id, task_id, cycle_key, status, amount_kobo, ledger_tx_id, receipt_url, created_at
              ) VALUES (?, ?, ?, ?, 'EXECUTED', ?, ?, NULL, ?)`,
            )
            .run(execId, vaultId, task.id, cycleKey, taskAmountKobo, ledgerTxId, nowIso);

          if (allocRow) {
            if (remainingAllocKobo > 0) {
              await this.db.db
                .prepare("UPDATE autopilot_allocations SET allocated_kobo = ?, updated_at = ? WHERE id = ?")
                .run(remainingAllocKobo, nowIso, allocRow.id);
            } else {
              await this.db.db
                .prepare("DELETE FROM autopilot_allocations WHERE id = ?")
                .run(allocRow.id);
            }
          }

          if (fromMainKobo > 0) {
            await this.db.db
              .prepare("UPDATE vaults SET main_balance_ngn = ? WHERE id = ?")
              .run(mainBalanceKobo / 100, vaultId);
          }

          await this.db.db
            .prepare(
              `UPDATE agent_tasks
               SET last_run_at = ?,
                   status = CASE WHEN schedule = 'ONE_TIME' THEN 'COMPLETED' ELSE status END
               WHERE id = ? AND vault_id = ?`,
            )
            .run(nowIso, task.id, vaultId);

          const receipt = await this.storage
            .putJsonReceipt(`autopilot_${task.id}_${cycleKey}_${execId}.json`, {
              vaultId,
              executionId: execId,
              taskId: task.id,
              title: task.title,
              tag: task.tag,
              cycleKey,
              executedAt: nowIso,
              executionMode: "AUTOPILOT_SIMULATED",
              totalAmountNgn: task.totalAmountNgn,
              fromAllocatedNgn: fromAllocKobo / 100,
              fromAvailableMainNgn: fromMainKobo / 100,
              status: "SIMULATED",
              recipients: summarizeRecipients(task.recipients),
              authorisationId: authRow.id,
            })
            .catch(() => null);

          if (receipt?.url) {
            await this.db.db
              .prepare("UPDATE autopilot_executions SET receipt_url = ? WHERE id = ?")
              .run(receipt.url, execId);
          }

          await this.db.db
            .prepare(
              `INSERT INTO ledger_transactions (
                id, vault_id, kind, title, amount_ngn, amount_xlm, tag, status,
                stellar_tx_hash, stellar_explorer_url, metadata_json, created_at
              ) VALUES (?, ?, 'TASK_BATCH_PAYOUT', ?, ?, 0, ?, 'SIMULATED', NULL, NULL, ?, ?)`,
            )
            .run(
              ledgerTxId,
              vaultId,
              `Executed "${task.title}" (${task.recipients.length} ${task.recipients.length === 1 ? "recipient" : "recipients"} · Autopilot ${cycleKey})`,
              task.totalAmountNgn,
              task.tag,
              JSON.stringify({
                taskId: task.id,
                executionId: execId,
                authorisationId: authRow.id,
                cycleKey,
                fromAllocatedNgn: fromAllocKobo / 100,
                fromAvailableMainNgn: fromMainKobo / 100,
                receiptUrl: receipt?.url ?? null,
                executionMode: "AUTOPILOT_SIMULATED",
                simulationOnly: true,
              }),
              nowIso,
            );

          results.push({
            taskId: task.id,
            title: task.title,
            status: "EXECUTED",
            amountNgn: task.totalAmountNgn,
            cycleKey,
            receiptUrl: receipt?.url ?? null,
            ledgerTxId,
          });
        }

        return results;
      });

      outcomes.push(...vaultOutcomes);
    }

    return outcomes;
  }

  // --- Emergency Mode ---

  public async previewEmergencyMode(vaultId: string): Promise<EmergencyModePreview> {
    const vault = await this.getVaultOrThrow(vaultId);
    const plan = readPriorities(vault.bob_autopilot_json);
    const priorityIds = plan?.ids ?? [];
    const tasks = await this.listVaultTasks(vaultId);

    const allocRows = (await this.db.db
      .prepare("SELECT task_id, allocated_kobo FROM autopilot_allocations WHERE vault_id = ?")
      .all(vaultId)) as Array<{ task_id: string; allocated_kobo: number }>;
    const allocMap = new Map(
      allocRows.map((r) => [String(r.task_id), Math.max(0, Math.round(Number(r.allocated_kobo)))]),
    );

    const protectedBills: EmergencyBillItem[] = [];
    const eligibleBills: EmergencyBillItem[] = [];

    for (const task of tasks) {
      if (task.status !== "ACTIVE" || task.schedule === "MANUAL") continue;
      const essential = isEssentialTask(task, priorityIds);
      const item: EmergencyBillItem = {
        taskId: task.id,
        title: task.title,
        tag: task.tag,
        schedule: task.schedule,
        amountNgn: task.totalAmountNgn,
        allocatedNgn: (allocMap.get(task.id) ?? 0) / 100,
        essential,
        reason: essential ? "Protected essential or priority bill" : "Eligible to pause in PayEven",
      };
      if (essential) protectedBills.push(item);
      else eligibleBills.push(item);
    }

    const pauseRows = (await this.db.db
      .prepare(
        `SELECT task_id, released_kobo, paused_at FROM emergency_pauses
         WHERE vault_id = ? AND resumed_at IS NULL ORDER BY paused_at DESC`,
      )
      .all(vaultId)) as Array<{ task_id: string; released_kobo: number; paused_at: string }>;
    const pauseByTask = new Map(pauseRows.map((r) => [String(r.task_id), r]));

    const pausedBills = tasks
      .filter((t) => t.status === "PAUSED")
      .map((t) => {
        const rec = pauseByTask.get(t.id);
        return {
          taskId: t.id,
          title: t.title,
          tag: t.tag,
          schedule: t.schedule,
          amountNgn: t.totalAmountNgn,
          allocatedNgn: 0,
          essential: isEssentialTask(t, priorityIds),
          pausedAt: rec ? String(rec.paused_at) : t.createdAt,
          releasedNgn: rec ? Math.round(Number(rec.released_kobo)) / 100 : 0,
        };
      });

    const totalReleasableKobo = eligibleBills.reduce(
      (sum, b) => sum + Math.round(b.allocatedNgn * 100),
      0,
    );

    return {
      protectedBills,
      eligibleBills,
      pausedBills,
      totalReleasableNgn: totalReleasableKobo / 100,
      disclaimer: EMERGENCY_DISCLAIMER,
    };
  }

  public async pauseEmergencyBills(
    vaultId: string,
    input: { taskIds: string[]; confirm: boolean },
    nowMs = this.clock(),
  ): Promise<{ pausedIds: string[]; releasedNgn: number; disclaimer: string }> {
    if (!input.confirm) {
      throw new Error("Explicit confirmation is required before pausing scheduled payments.");
    }
    const uniqueIds = [...new Set(input.taskIds.filter(Boolean))];
    if (!uniqueIds.length) {
      throw new Error("Select at least one eligible scheduled payment to pause.");
    }

    const nowIso = new Date(nowMs).toISOString();
    let totalReleasedKobo = 0;

    await this.db.db.transaction(async () => {
      await this.db.db.lockRow("vaults", vaultId);
      const vault = await this.getVaultOrThrow(vaultId);
      const plan = readPriorities(vault.bob_autopilot_json);
      const priorityIds = plan?.ids ?? [];
      const tasks = await this.listVaultTasks(vaultId);
      const taskMap = new Map(tasks.map((t) => [t.id, t]));

      for (const taskId of uniqueIds) {
        const task = taskMap.get(taskId);
        if (!task || task.status !== "ACTIVE" || task.schedule === "MANUAL") {
          throw new Error("One or more selected bills are not active scheduled payments.");
        }
        if (isEssentialTask(task, priorityIds)) {
          throw new Error(
            `"${task.title}" is a protected essential bill and cannot be paused in Emergency Mode.`,
          );
        }
      }

      for (const taskId of uniqueIds) {
        await this.db.db
          .prepare("UPDATE agent_tasks SET status = 'PAUSED' WHERE id = ? AND vault_id = ?")
          .run(taskId, vaultId);

        // Retire pending approval proposals for paused bills so they cannot execute accidentally.
        await this.db.db
          .prepare(
            "UPDATE agent_proposals SET status = 'REJECTED', resolved_at = ? WHERE vault_id = ? AND task_id = ? AND status = 'PENDING_APPROVAL'",
          )
          .run(nowIso, vaultId, taskId);

        const allocRow = (await this.db.db
          .prepare(
            "SELECT id, allocated_kobo FROM autopilot_allocations WHERE vault_id = ? AND task_id = ?",
          )
          .get(vaultId, taskId)) as { id: string; allocated_kobo: number } | undefined;
        const releasedKobo = Math.max(0, Math.round(Number(allocRow?.allocated_kobo ?? 0)));
        totalReleasedKobo += releasedKobo;

        if (allocRow) {
          await this.db.db
            .prepare("DELETE FROM autopilot_allocations WHERE id = ?")
            .run(allocRow.id);
        }

        await this.db.db
          .prepare(
            `INSERT INTO emergency_pauses (
              id, vault_id, task_id, released_kobo, paused_at, resumed_at, next_eligible_cycle
            ) VALUES (?, ?, ?, ?, ?, NULL, NULL)`,
          )
          .run(this.db.generateId("epause"), vaultId, taskId, releasedKobo, nowIso);
      }

      if (totalReleasedKobo > 0) {
        const nextMainKobo = Math.round(Number(vault.main_balance_ngn) * 100) + totalReleasedKobo;
        await this.db.db
          .prepare("UPDATE vaults SET main_balance_ngn = ? WHERE id = ?")
          .run(nextMainKobo / 100, vaultId);

        await this.db.db
          .prepare(
            `INSERT INTO ledger_transactions (
              id, vault_id, kind, title, amount_ngn, amount_xlm, tag, status,
              stellar_tx_hash, stellar_explorer_url, metadata_json, created_at
            ) VALUES (?, ?, 'EMERGENCY_RELEASE', ?, ?, 0, 'Emergency Mode', 'SIMULATED', NULL, NULL, ?, ?)`,
          )
          .run(
            this.db.generateId("tx"),
            vaultId,
            `Emergency Mode paused ${uniqueIds.length} schedule${uniqueIds.length === 1 ? "" : "s"} & released ₦${(totalReleasedKobo / 100).toLocaleString("en-NG")}`,
            totalReleasedKobo / 100,
            JSON.stringify({
              pausedTaskIds: uniqueIds,
              releasedNgn: totalReleasedKobo / 100,
              disclaimer: EMERGENCY_DISCLAIMER,
              simulationOnly: true,
            }),
            nowIso,
          );
      }
    });

    return {
      pausedIds: uniqueIds,
      releasedNgn: totalReleasedKobo / 100,
      disclaimer: EMERGENCY_DISCLAIMER,
    };
  }

  public async resumeEmergencyBills(
    vaultId: string,
    input: { taskIds: string[] },
    nowMs = this.clock(),
  ): Promise<{ resumedIds: string[]; nextCycles: Record<string, string | null> }> {
    const uniqueIds = [...new Set(input.taskIds.filter(Boolean))];
    if (!uniqueIds.length) {
      throw new Error("Select at least one paused schedule to resume.");
    }

    const nowIso = new Date(nowMs).toISOString();
    const nextCycles: Record<string, string | null> = {};

    await this.db.db.transaction(async () => {
      await this.db.db.lockRow("vaults", vaultId);
      const tasks = await this.listVaultTasks(vaultId);
      const taskMap = new Map(tasks.map((t) => [t.id, t]));

      for (const taskId of uniqueIds) {
        const task = taskMap.get(taskId);
        if (!task || task.status !== "PAUSED") {
          throw new Error("Only paused bills in your account can be resumed.");
        }

        const nextCycle = nextFutureCycleKey(task.schedule, nowMs);
        nextCycles[taskId] = nextCycle;

        // Set status back to ACTIVE and mark last_run_at = nowIso if recurring so weekly/monthly
        // runners never fire surprise catch-up charges for the paused window.
        await this.db.db
          .prepare("UPDATE agent_tasks SET status = 'ACTIVE' WHERE id = ? AND vault_id = ?")
          .run(taskId, vaultId);

        await this.db.db
          .prepare(
            `UPDATE emergency_pauses
             SET resumed_at = ?, next_eligible_cycle = ?
             WHERE vault_id = ? AND task_id = ? AND resumed_at IS NULL`,
          )
          .run(nowIso, nextCycle, vaultId, taskId);
      }
    });

    return { resumedIds: uniqueIds, nextCycles };
  }
}
