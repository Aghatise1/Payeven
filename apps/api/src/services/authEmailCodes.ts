import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import type { PayFairDatabase } from "../db/database.js";

export type EmailCodePurpose = "signup" | "reset";

export class AuthEmailCodes {
  constructor(private readonly database: PayFairDatabase, private readonly secret: string) {}

  get enabled() {
    return this.secret.length >= 32;
  }

  private digest(email: string, purpose: EmailCodePurpose, code: string) {
    return createHmac("sha256", this.secret).update(JSON.stringify([email, purpose, code])).digest("hex");
  }

  issue(email: string, purpose: EmailCodePurpose): string | null {
    if (!this.enabled) return null;
    const db = this.database.db;
    const now = Date.now();
    db.prepare("DELETE FROM auth_email_codes WHERE expires_at <= ?").run(now);
    const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
    const result = db.prepare(`
      INSERT INTO auth_email_codes (email, purpose, digest, expires_at, resend_after)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(email, purpose) DO UPDATE SET digest = excluded.digest,
        expires_at = excluded.expires_at, resend_after = excluded.resend_after, attempts = 0
      WHERE auth_email_codes.resend_after <= ?
    `).run(email, purpose, this.digest(email, purpose, code), now + 600_000, now + 60_000, now);
    return result.changes ? code : null;
  }

  consume(email: string, purpose: EmailCodePurpose, code: string): boolean {
    if (!this.enabled || !/^\d{6}$/.test(code)) return false;
    const db = this.database.db;
    const row = db.prepare("SELECT digest, expires_at, attempts FROM auth_email_codes WHERE email = ? AND purpose = ?")
      .get(email, purpose) as { digest: string; expires_at: number; attempts: number } | undefined;
    if (!row || row.expires_at <= Date.now() || row.attempts >= 5) return false;
    const valid = timingSafeEqual(Buffer.from(row.digest, "hex"), Buffer.from(this.digest(email, purpose, code), "hex"));
    if (valid) {
      db.prepare("DELETE FROM auth_email_codes WHERE email = ? AND purpose = ?").run(email, purpose);
    } else {
      db.prepare("UPDATE auth_email_codes SET attempts = attempts + 1 WHERE email = ? AND purpose = ?").run(email, purpose);
    }
    return valid;
  }
}
