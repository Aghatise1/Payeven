import crypto from "node:crypto";
import type { AuthSessionResponse, AuthUser } from "@payfair/shared";
import type { PayFairDatabase } from "../db/database.js";
import type { PayFairService } from "./payfairService.js";

/**
 * Local SQLite Auth Service (temporary laptop database layer).
 * Designed behind a clean async contract so swapping to Supabase Auth + Postgres
 * only requires replacing this service implementation.
 */
export interface AuthRepository {
  signUp(input: { name: string; email: string; password: string }): Promise<AuthSessionResponse>;
  login(input: { email: string; password: string }): Promise<AuthSessionResponse>;
  getSessionUser(token: string): AuthUser | null;
  logout(token: string): void;
  pinAccess(token: string, user: AuthUser, touch?: boolean): "setup" | "unlock" | "ready";
  unlockSession(token: string): void;
  setupPin(userId: string, pin: string, timeoutMinutes?: number): AuthUser;
  verifyPin(userId: string, pin: string): boolean;
  updatePinSettings(userId: string, timeoutMinutes: number): AuthUser;
  exchangeSupabaseGoogleCode(code: string, verifier: string): Promise<AuthSessionResponse>;
}

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}

function verifyPassword(password: string, salt: string, storedHex: string): boolean {
  const derived = Buffer.from(hashPassword(password, salt), "hex");
  const expected = Buffer.from(storedHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export class LocalSqliteAuthService implements AuthRepository {
  constructor(
    private readonly db: PayFairDatabase,
    private readonly payfair: PayFairService
  ) {}

  public async signUp(input: {
    name: string;
    email: string;
    password: string;
  }): Promise<AuthSessionResponse> {
    const email = input.email.trim().toLowerCase();
    const name = input.name.trim();

    const existing = this.db.db
      .prepare("SELECT id FROM users WHERE email = ?")
      .get(email) as { id?: string } | undefined;

    if (existing?.id) {
      throw new Error("An account with that email already exists. Try signing in.");
    }

    // Only the explicit demo account gets pre-seeded demo cards/balances.
    // All real user signups start with a clean, empty, isolated vault (₦0, 0 cards, no auto-wallet).
    const vaultSnap =
      email === "demo@payeven.app"
        ? await this.payfair.createDemoVault(name)
        : this.payfair.createEmptyVault(name);
    const userId = this.db.generateId("usr");
    const salt = crypto.randomBytes(16).toString("hex");
    const passwordHash = hashPassword(input.password, salt);
    const now = new Date().toISOString();

    this.db.db
      .prepare(
        `INSERT INTO users (id, name, email, password_hash, password_salt, vault_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(userId, name, email, passwordHash, salt, vaultSnap.vault.id, now);

    const token = this.createSession(userId);
    return {
      token,
      user: {
        id: userId,
        name,
        email,
        vaultId: vaultSnap.vault.id,
        hasPin: email === "demo@payeven.app",
        pinTimeoutMinutes: 15,
        createdAt: now,
      },
    };
  }

  public async login(input: {
    email: string;
    password: string;
  }): Promise<AuthSessionResponse> {
    const email = input.email.trim().toLowerCase();
    const row = this.db.db
      .prepare("SELECT * FROM users WHERE email = ?")
      .get(email) as
      | {
          id: string;
          name: string;
          email: string;
          password_hash: string;
          password_salt: string;
          vault_id: string;
          pin_hash: string | null;
          pin_timeout_minutes: number | null;
          created_at: string;
        }
      | undefined;

    if (!row) {
      throw new Error("No account found for that email. Create an account first.");
    }

    if (!verifyPassword(input.password, row.password_salt, row.password_hash)) {
      throw new Error("Incorrect password. Please try again.");
    }

    const token = this.createSession(row.id);
    return {
      token,
      user: {
        id: row.id,
        name: row.name,
        email: row.email,
        vaultId: row.vault_id,
        hasPin: Boolean(row.pin_hash),
        pinTimeoutMinutes: row.pin_timeout_minutes ?? 15,
        createdAt: row.created_at,
      },
    };
  }

  public getSessionUser(token: string): AuthUser | null {
    if (!token) return null;
    const row = this.db.db
      .prepare(
        `SELECT u.id, u.name, u.email, u.vault_id, u.pin_hash, u.pin_timeout_minutes, u.created_at, s.expires_at
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token = ?`
      )
      .get(token) as
      | {
          id: string;
          name: string;
          email: string;
          vault_id: string;
          pin_hash: string | null;
          pin_timeout_minutes: number | null;
          created_at: string;
          expires_at: string;
        }
      | undefined;

    if (!row) return null;
    if (Date.parse(row.expires_at) < Date.now()) {
      this.logout(token);
      return null;
    }

    return {
      id: row.id,
      name: row.name,
      email: row.email,
      vaultId: row.vault_id,
      hasPin: Boolean(row.pin_hash),
      pinTimeoutMinutes: row.pin_timeout_minutes ?? 15,
      createdAt: row.created_at,
    };
  }

  public logout(token: string): void {
    if (!token) return;
    this.db.db.prepare("DELETE FROM sessions WHERE token = ?").run(token);
  }

  public pinAccess(token: string, user: AuthUser, touch = false): "setup" | "unlock" | "ready" {
    if (!user.hasPin) return "setup";
    const session = this.db.db.prepare("SELECT pin_active_at FROM sessions WHERE token = ?")
      .get(token) as { pin_active_at: number | null } | undefined;
    const now = Date.now();
    if (!session?.pin_active_at ||
        (user.pinTimeoutMinutes && now - session.pin_active_at >= user.pinTimeoutMinutes * 60_000)) {
      return "unlock";
    }
    if (touch) this.unlockSession(token);
    return "ready";
  }

  public unlockSession(token: string): void {
    this.db.db.prepare("UPDATE sessions SET pin_active_at = ? WHERE token = ?")
      .run(Date.now(), token);
  }

  public setupPin(userId: string, pin: string, timeoutMinutes?: number): AuthUser {
    if (!/^\d{4}$/.test(pin)) {
      throw new Error("PIN must be exactly 4 digits.");
    }
    const salt = crypto.randomBytes(16).toString("hex");
    const hash = hashPassword(pin, salt);
    if (typeof timeoutMinutes === "number") {
      this.db.db
        .prepare("UPDATE users SET pin_hash = ?, pin_salt = ?, pin_timeout_minutes = ? WHERE id = ? AND pin_hash IS NULL")
        .run(hash, salt, timeoutMinutes, userId);
    } else {
      this.db.db
        .prepare("UPDATE users SET pin_hash = ?, pin_salt = ? WHERE id = ? AND pin_hash IS NULL")
        .run(hash, salt, userId);
    }
    return this.getUserByIdOrThrow(userId);
  }

  public verifyPin(userId: string, pin: string): boolean {
    const row = this.db.db
      .prepare("SELECT pin_hash, pin_salt, pin_failures, pin_blocked_until FROM users WHERE id = ?")
      .get(userId) as { pin_hash: string | null; pin_salt: string | null; pin_failures: number; pin_blocked_until: number } | undefined;
    const now = Date.now();
    if (!row?.pin_hash || !row.pin_salt || row.pin_blocked_until > now) return false;
    const valid = verifyPassword(pin, row.pin_salt, row.pin_hash);
    const failures = valid ? 0 : (row.pin_blocked_until ? 0 : row.pin_failures) + 1;
    this.db.db.prepare("UPDATE users SET pin_failures = ?, pin_blocked_until = ? WHERE id = ?")
      .run(failures, failures >= 5 ? now + 5 * 60_000 : 0, userId);
    return valid;
  }

  public updatePinSettings(userId: string, timeoutMinutes: number): AuthUser {
    this.db.db
      .prepare("UPDATE users SET pin_timeout_minutes = ? WHERE id = ?")
      .run(timeoutMinutes, userId);
    return this.getUserByIdOrThrow(userId);
  }

  public async exchangeSupabaseGoogleCode(code: string, verifier: string): Promise<AuthSessionResponse> {
    const supabaseUrl = process.env.SUPABASE_URL?.trim();
    const apiKey = process.env.SUPABASE_ANON_KEY?.trim();
    if (!supabaseUrl || !apiKey) {
      throw new Error("Supabase OAuth is not configured on the API server.");
    }

    const res = await fetch(`${supabaseUrl.replace(/\/$/, "")}/auth/v1/token?grant_type=pkce`, {
      method: "POST",
      headers: { apikey: apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({ auth_code: code, code_verifier: verifier }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      throw new Error("Google sign-in token could not be verified. Please try again.");
    }

    const { user: supaUser } = (await res.json()) as {
      user?: {
        id: string;
        email?: string;
        email_confirmed_at?: string;
        identities?: Array<{ provider: string }>;
        user_metadata?: { full_name?: string; name?: string };
      };
    };
    const email = supaUser?.email?.trim().toLowerCase();
    if (!email || !supaUser?.id || !supaUser.email_confirmed_at ||
        !supaUser.identities?.some((identity) => identity.provider === "google")) {
      throw new Error("Google did not return a verified identity.");
    }

    const existing = this.db.db
      .prepare("SELECT * FROM users WHERE supabase_user_id = ?")
      .get(supaUser.id) as
      | {
          id: string;
          name: string;
          email: string;
          vault_id: string;
          pin_hash: string | null;
          pin_timeout_minutes: number | null;
          created_at: string;
        }
      | undefined;

    if (existing) {
      const token = this.createSession(existing.id);
      return {
        token,
        user: {
          id: existing.id,
          name: existing.name,
          email: existing.email,
          vaultId: existing.vault_id,
          hasPin: Boolean(existing.pin_hash),
          pinTimeoutMinutes: existing.pin_timeout_minutes ?? 15,
          createdAt: existing.created_at,
        },
      };
    }

    if (this.db.db.prepare("SELECT 1 FROM users WHERE email = ?").get(email)) {
      throw new Error("This email already has a PayEven account. Sign in with your password.");
    }
    const displayName =
      supaUser.user_metadata?.full_name?.trim() ||
      supaUser.user_metadata?.name?.trim() ||
      email.split("@")[0] ||
      "PayEven Member";
    const vaultSnap = this.payfair.createEmptyVault(displayName);
    const userId = this.db.generateId("usr");
    const salt = crypto.randomBytes(16).toString("hex");
    const randomPw = crypto.randomBytes(24).toString("hex");
    const passwordHash = hashPassword(randomPw, salt);
    const now = new Date().toISOString();

    this.db.db
      .prepare(
        `INSERT INTO users (id, name, email, password_hash, password_salt, vault_id, created_at, supabase_user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(userId, displayName, email, passwordHash, salt, vaultSnap.vault.id, now, supaUser.id);

    const token = this.createSession(userId);
    return {
      token,
      user: {
        id: userId,
        name: displayName,
        email,
        vaultId: vaultSnap.vault.id,
        hasPin: false,
        pinTimeoutMinutes: 15,
        createdAt: now,
      },
    };
  }

  private getUserByIdOrThrow(userId: string): AuthUser {
    const row = this.db.db
      .prepare("SELECT id, name, email, vault_id, pin_hash, pin_timeout_minutes, created_at FROM users WHERE id = ?")
      .get(userId) as
      | {
          id: string;
          name: string;
          email: string;
          vault_id: string;
          pin_hash: string | null;
          pin_timeout_minutes: number | null;
          created_at: string;
        }
      | undefined;
    if (!row) throw new Error("User account not found.");
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      vaultId: row.vault_id,
      hasPin: Boolean(row.pin_hash),
      pinTimeoutMinutes: row.pin_timeout_minutes ?? 15,
      createdAt: row.created_at,
    };
  }

  private createSession(userId: string): string {
    const token = crypto.randomBytes(32).toString("hex");
    const now = new Date();
    const expires = new Date(now.getTime() + SESSION_TTL_MS);
    this.db.db
      .prepare(
        `INSERT INTO sessions (token, user_id, created_at, expires_at)
         VALUES (?, ?, ?, ?)`
      )
      .run(token, userId, now.toISOString(), expires.toISOString());
    return token;
  }
}
