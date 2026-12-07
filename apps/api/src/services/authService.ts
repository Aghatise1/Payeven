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

    // Provision a dedicated Stellar Testnet vault for this user
    const vaultSnap = await this.payfair.createDemoVault(name);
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
        createdAt: row.created_at,
      },
    };
  }

  public getSessionUser(token: string): AuthUser | null {
    if (!token) return null;
    const row = this.db.db
      .prepare(
        `SELECT u.id, u.name, u.email, u.vault_id, u.created_at, s.expires_at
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
      createdAt: row.created_at,
    };
  }

  public logout(token: string): void {
    if (!token) return;
    this.db.db.prepare("DELETE FROM sessions WHERE token = ?").run(token);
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
