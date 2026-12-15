import crypto from "node:crypto";
import type { WeeklyReportSettings } from "@payfair/shared";
import type { PayFairDatabase } from "../db/database.js";
import { sendWeeklyBobReportEmail, type EmailSendResult } from "./emailService.js";
import { personalReply } from "./bobInsights.js";

const RETRY_BACKOFF_MS = [5 * 60_000, 15 * 60_000, 60 * 60_000];
const MAX_ATTEMPTS = RETRY_BACKOFF_MS.length + 1;

export type WeeklyReportMailer = (params: {
  to: string;
  name: string;
  weekKey: string;
  reportUrl: string;
  unsubscribeUrl: string;
  headline: string;
}) => Promise<EmailSendResult>;

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

export interface LocalTimeParts {
  year: number;
  month: number;
  day: number;
  /** 1 = Monday .. 7 = Sunday */
  dayOfWeek: number;
  hour: number;
  weekKey: string;
}

export function getLocalTimeParts(nowMs: number, timeZone: string): LocalTimeParts {
  const tz = isValidTimezone(timeZone) ? timeZone : "UTC";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  }).formatToParts(new Date(nowMs));

  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const hour = Number(map.hour) % 24;
  const weekdayMap: Record<string, number> = {
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
    Sun: 7,
  };
  const dayOfWeek = weekdayMap[map.weekday] ?? 1;

  // Compute ISO week key from the local calendar date (year, month, day).
  const target = new Date(Date.UTC(year, month - 1, day));
  const dayNum = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((target.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  const weekKey = `${target.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;

  return { year, month, day, dayOfWeek, hour, weekKey };
}

/**
 * Returns true if the current local time is at or past the user's scheduled weekly slot
 * for this ISO week (supports catch-up for missed runs when the API was asleep).
 */
export function isWeeklySlotDue(
  local: LocalTimeParts,
  scheduledDayOfWeek: number,
  scheduledHourLocal: number,
): boolean {
  if (local.dayOfWeek > scheduledDayOfWeek) return true;
  if (local.dayOfWeek < scheduledDayOfWeek) return false;
  return local.hour >= scheduledHourLocal;
}

export interface WeeklyTickResult {
  vaultId: string;
  weekKey: string;
  status:
    | "SENT"
    | "RETRY_PENDING"
    | "FAILED_PERMANENT"
    | "SKIPPED_NOT_DUE"
    | "SKIPPED_ALREADY_SENT"
    | "SKIPPED_BACKOFF"
    | "SKIPPED_UNVERIFIED";
  emailId?: string;
  error?: string;
}

export class WeeklyReportService {
  constructor(
    private readonly db: PayFairDatabase,
    private readonly mailer: WeeklyReportMailer = sendWeeklyBobReportEmail,
    private readonly clock: () => number = () => Date.now(),
    private readonly siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://payeven.app").replace(/\/+$/, ""),
    private readonly apiBaseUrl = (
      process.env.PUBLIC_API_URL ||
      process.env.RENDER_EXTERNAL_URL ||
      "http://localhost:4000"
    ).replace(/\/+$/, ""),
  ) {}

  private async ensureSettingsRow(vaultId: string, userId: string): Promise<{
    vault_id: string;
    user_id: string;
    enabled: number;
    timezone: string;
    day_of_week: number;
    hour_local: number;
    unsubscribe_token: string;
  }> {
    const existing = (await this.db.db
      .prepare("SELECT * FROM weekly_report_settings WHERE vault_id = ?")
      .get(vaultId)) as
      | {
          vault_id: string;
          user_id: string;
          enabled: number;
          timezone: string;
          day_of_week: number;
          hour_local: number;
          unsubscribe_token: string;
        }
      | undefined;
    if (existing) return existing;

    const token = crypto.randomBytes(24).toString("hex");
    const nowIso = new Date(this.clock()).toISOString();
    await this.db.db
      .prepare(
        `INSERT INTO weekly_report_settings (
          vault_id, user_id, enabled, timezone, day_of_week, hour_local, unsubscribe_token, updated_at
        ) VALUES (?, ?, 0, 'Africa/Lagos', 1, 8, ?, ?)
        ON CONFLICT(vault_id) DO NOTHING`,
      )
      .run(vaultId, userId, token, nowIso);

    return (await this.db.db
      .prepare("SELECT * FROM weekly_report_settings WHERE vault_id = ?")
      .get(vaultId)) as {
      vault_id: string;
      user_id: string;
      enabled: number;
      timezone: string;
      day_of_week: number;
      hour_local: number;
      unsubscribe_token: string;
    };
  }

  public async getSettings(vaultId: string): Promise<WeeklyReportSettings> {
    const userRow = (await this.db.db
      .prepare("SELECT id, email_verified_at FROM users WHERE vault_id = ? LIMIT 1")
      .get(vaultId)) as { id: string; email_verified_at: string | null } | undefined;

    const emailVerified = Boolean(userRow?.email_verified_at);
    const settingsRow = (await this.db.db
      .prepare("SELECT * FROM weekly_report_settings WHERE vault_id = ?")
      .get(vaultId)) as
      | {
          enabled: number;
          timezone: string;
          day_of_week: number;
          hour_local: number;
        }
      | undefined;

    const lastDelivery = (await this.db.db
      .prepare(
        `SELECT week_key, sent_at, status FROM weekly_report_deliveries
         WHERE vault_id = ? ORDER BY updated_at DESC LIMIT 1`,
      )
      .get(vaultId)) as { week_key: string; sent_at: string | null; status: string } | undefined;

    return {
      enabled: Boolean(settingsRow?.enabled),
      timezone: settingsRow?.timezone ? String(settingsRow.timezone) : "Africa/Lagos",
      dayOfWeek: settingsRow ? Number(settingsRow.day_of_week) : 1,
      hourLocal: settingsRow ? Number(settingsRow.hour_local) : 8,
      emailVerified,
      lastSentWeek: lastDelivery?.sent_at ? String(lastDelivery.week_key) : null,
      lastSentAt: lastDelivery?.sent_at ? String(lastDelivery.sent_at) : null,
      lastStatus: lastDelivery ? String(lastDelivery.status) : null,
    };
  }

  public async updateSettings(
    vaultId: string,
    userId: string,
    input: {
      enabled: boolean;
      timezone?: string;
      dayOfWeek?: number;
      hourLocal?: number;
    },
  ): Promise<WeeklyReportSettings> {
    const user = (await this.db.db
      .prepare("SELECT id, vault_id, email_verified_at FROM users WHERE id = ?")
      .get(userId)) as { id: string; vault_id: string; email_verified_at: string | null } | undefined;
    if (!user || user.vault_id !== vaultId) {
      throw new Error("Account mismatch.");
    }
    if (input.enabled && !user.email_verified_at) {
      throw new Error("Verify your email address before enabling weekly email reports.");
    }

    const row = await this.ensureSettingsRow(vaultId, userId);
    const nextTz = input.timezone?.trim() || row.timezone;
    if (!isValidTimezone(nextTz)) {
      throw new Error("Choose a valid IANA time zone (for example Africa/Lagos or UTC).");
    }
    const nextDay = input.dayOfWeek ?? Number(row.day_of_week);
    const nextHour = input.hourLocal ?? Number(row.hour_local);
    if (!Number.isInteger(nextDay) || nextDay < 1 || nextDay > 7) {
      throw new Error("Delivery day must be between Monday (1) and Sunday (7).");
    }
    if (!Number.isInteger(nextHour) || nextHour < 0 || nextHour > 23) {
      throw new Error("Delivery hour must be between 0 and 23.");
    }

    await this.db.db
      .prepare(
        `UPDATE weekly_report_settings
         SET enabled = ?, timezone = ?, day_of_week = ?, hour_local = ?, updated_at = ?
         WHERE vault_id = ?`,
      )
      .run(input.enabled ? 1 : 0, nextTz, nextDay, nextHour, new Date(this.clock()).toISOString(), vaultId);

    return this.getSettings(vaultId);
  }

  public async unsubscribeByToken(token: string): Promise<boolean> {
    const clean = token.trim();
    if (!/^[a-f0-9]{48}$/.test(clean)) return false;
    const res = await this.db.db
      .prepare("UPDATE weekly_report_settings SET enabled = 0, updated_at = ? WHERE unsubscribe_token = ?")
      .run(new Date(this.clock()).toISOString(), clean);
    return res.changes > 0;
  }

  /**
   * Returns the private Weekly Bob Report for the authenticated vault (either a stored week or live).
   */
  public async getPrivateReport(
    vaultId: string,
    weekKey?: string,
    nowMs = this.clock(),
  ): Promise<{ weekKey: string; text: string; sentAt: string | null }> {
    if (weekKey) {
      const saved = (await this.db.db
        .prepare(
          "SELECT week_key, report_text, sent_at FROM weekly_report_deliveries WHERE vault_id = ? AND week_key = ?",
        )
        .get(vaultId, weekKey)) as
        | { week_key: string; report_text: string | null; sent_at: string | null }
        | undefined;
      if (saved?.report_text) {
        return {
          weekKey: String(saved.week_key),
          text: String(saved.report_text),
          sentAt: saved.sent_at ? String(saved.sent_at) : null,
        };
      }
    }
    const settings = await this.getSettings(vaultId);
    const local = getLocalTimeParts(nowMs, settings.timezone);
    const generated = await personalReply(this.db.db, vaultId, "Weekly report", nowMs);
    return {
      weekKey: weekKey || local.weekKey,
      text: generated?.text || "No weekly report available yet.",
      sentAt: null,
    };
  }

  /**
   * Processes all opted-in Weekly Bob Report subscribers for the current clock time.
   * Safe against duplicates, retries temporary failures with backoff, and handles missed runs.
   */
  public async runDueReports(nowMs = this.clock()): Promise<WeeklyTickResult[]> {
    const subscribers = (await this.db.db
      .prepare(
        `SELECT s.vault_id, s.user_id, s.timezone, s.day_of_week, s.hour_local, s.unsubscribe_token,
                u.email, u.name, u.email_verified_at
         FROM weekly_report_settings s
         JOIN users u ON u.id = s.user_id
         WHERE s.enabled = 1`,
      )
      .all()) as Array<{
      vault_id: string;
      user_id: string;
      timezone: string;
      day_of_week: number;
      hour_local: number;
      unsubscribe_token: string;
      email: string;
      name: string;
      email_verified_at: string | null;
    }>;

    const results: WeeklyTickResult[] = [];
    const nowIso = new Date(nowMs).toISOString();

    for (const sub of subscribers) {
      const vaultId = String(sub.vault_id);
      const local = getLocalTimeParts(nowMs, String(sub.timezone));
      const weekKey = local.weekKey;

      if (!sub.email_verified_at) {
        results.push({ vaultId, weekKey, status: "SKIPPED_UNVERIFIED" });
        continue;
      }

      if (!isWeeklySlotDue(local, Number(sub.day_of_week), Number(sub.hour_local))) {
        results.push({ vaultId, weekKey, status: "SKIPPED_NOT_DUE" });
        continue;
      }

      // Atomically claim or check delivery state for (vault_id, week_key).
      const claim = await this.db.db.transaction(async () => {
        await this.db.db.lockRow("vaults", vaultId);
        const existing = (await this.db.db
          .prepare(
            "SELECT * FROM weekly_report_deliveries WHERE vault_id = ? AND week_key = ?",
          )
          .get(vaultId, weekKey)) as
          | {
              id: string;
              status: string;
              attempts: number;
              next_retry_at: string | null;
              report_text: string | null;
            }
          | undefined;

        if (existing) {
          if (existing.status === "SENT") {
            return { action: "SKIP_SENT" as const };
          }
          if (existing.status === "FAILED_PERMANENT") {
            return { action: "SKIP_FAILED" as const };
          }
          if (existing.status === "SENDING") {
            return { action: "SKIP_BACKOFF" as const };
          }
          if (existing.next_retry_at && Date.parse(String(existing.next_retry_at)) > nowMs) {
            return { action: "SKIP_BACKOFF" as const };
          }
          await this.db.db
            .prepare("UPDATE weekly_report_deliveries SET status = 'SENDING', updated_at = ? WHERE id = ?")
            .run(nowIso, existing.id);
          return {
            action: "SEND" as const,
            deliveryId: String(existing.id),
            attempts: Number(existing.attempts),
            reportText: existing.report_text ? String(existing.report_text) : null,
          };
        }

        const deliveryId = this.db.generateId("wrep");
        await this.db.db
          .prepare(
            `INSERT INTO weekly_report_deliveries (
              id, vault_id, user_id, week_key, status, attempts, next_retry_at,
              sent_at, email_id, report_text, last_error, created_at, updated_at
            ) VALUES (?, ?, ?, ?, 'SENDING', 0, NULL, NULL, NULL, NULL, NULL, ?, ?)`,
          )
          .run(deliveryId, vaultId, String(sub.user_id), weekKey, nowIso, nowIso);

        return { action: "SEND" as const, deliveryId, attempts: 0, reportText: null };
      });

      if (claim.action === "SKIP_SENT") {
        results.push({ vaultId, weekKey, status: "SKIPPED_ALREADY_SENT" });
        continue;
      }
      if (claim.action === "SKIP_FAILED") {
        results.push({ vaultId, weekKey, status: "FAILED_PERMANENT" });
        continue;
      }
      if (claim.action === "SKIP_BACKOFF") {
        results.push({ vaultId, weekKey, status: "SKIPPED_BACKOFF" });
        continue;
      }

      const reportText =
        claim.reportText ??
        (await personalReply(this.db.db, vaultId, "Weekly report", nowMs))?.text ??
        "Your Weekly Bob Report is ready in PayEven.";

      const reportUrl = `${this.siteUrl}/dashboard?tab=yield&weeklyReport=${encodeURIComponent(weekKey)}`;
      const unsubscribeUrl = `${this.apiBaseUrl}/api/weekly-report/unsubscribe?token=${encodeURIComponent(String(sub.unsubscribe_token))}`;
      const headline = `Your private Weekly Bob Report for ${weekKey} is ready.`;

      let sendResult: EmailSendResult;
      try {
        sendResult = await this.mailer({
          to: String(sub.email),
          name: String(sub.name),
          weekKey,
          reportUrl,
          unsubscribeUrl,
          headline,
        });
      } catch (err) {
        sendResult = {
          sent: false,
          provider: "local-outbox",
          error: err instanceof Error ? err.message : "Mail delivery error",
        };
      }

      const nextAttempts = claim.attempts + 1;
      if (sendResult.sent) {
        await this.db.db
          .prepare(
            `UPDATE weekly_report_deliveries
             SET status = 'SENT', attempts = ?, sent_at = ?, email_id = ?, report_text = ?,
                 next_retry_at = NULL, last_error = NULL, updated_at = ?
             WHERE id = ?`,
          )
          .run(nextAttempts, nowIso, sendResult.id ?? null, reportText, nowIso, claim.deliveryId);
        results.push({ vaultId, weekKey, status: "SENT", emailId: sendResult.id });
      } else if (nextAttempts >= MAX_ATTEMPTS) {
        await this.db.db
          .prepare(
            `UPDATE weekly_report_deliveries
             SET status = 'FAILED_PERMANENT', attempts = ?, report_text = ?,
                 next_retry_at = NULL, last_error = ?, updated_at = ?
             WHERE id = ?`,
          )
          .run(nextAttempts, reportText, sendResult.error ?? "Delivery failed", nowIso, claim.deliveryId);
        results.push({
          vaultId,
          weekKey,
          status: "FAILED_PERMANENT",
          error: sendResult.error,
        });
      } else {
        const backoffMs = RETRY_BACKOFF_MS[Math.min(nextAttempts - 1, RETRY_BACKOFF_MS.length - 1)];
        const retryAt = new Date(nowMs + backoffMs).toISOString();
        await this.db.db
          .prepare(
            `UPDATE weekly_report_deliveries
             SET status = 'RETRY_PENDING', attempts = ?, report_text = ?,
                 next_retry_at = ?, last_error = ?, updated_at = ?
             WHERE id = ?`,
          )
          .run(nextAttempts, reportText, retryAt, sendResult.error ?? "Temporary failure", nowIso, claim.deliveryId);
        results.push({
          vaultId,
          weekKey,
          status: "RETRY_PENDING",
          error: sendResult.error,
        });
      }
    }

    return results;
  }
}
