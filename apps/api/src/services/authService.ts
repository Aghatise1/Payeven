import crypto from "node:crypto";
import type { AuthSessionResponse, AuthUser } from "@payfair/shared";
import type { PayFairDatabase } from "../db/database.js";
import type { PayFairService } from "./payfairService.js";
import { AuthEmailCodes, type EmailCodePurpose } from "./authEmailCodes.js";
import { getEmailProviderStatus, sendAccountCode, sendSecurityAlertEmail } from "./emailService.js";

/**
 * Account authentication and PIN checks use the configured PayEven database.
 */
export interface AuthRepository {
  signUp(input: { name: string; username?: string; email: string; password: string; code?: string }): Promise<AuthSessionResponse>;
  requestEmailCode(email: string, purpose: Exclude<EmailCodePurpose,"pin">): Promise<boolean>;
  requestPinCode(user:AuthUser):Promise<boolean>;
  resetPin(user:AuthUser,code:string,pin:string):Promise<boolean>;
  resetPassword(email: string, code: string, password: string): Promise<void>;
  sendAccountAlert(userId: string, title: string, text: string): Promise<void>;
  emailVerified(userId: string): Promise<boolean>;
  login(input: { email: string; password: string }): Promise<AuthSessionResponse>;
  getSessionUser(token: string): Promise<AuthUser | null>;
  logout(token: string): Promise<void>;
  pinAccess(token: string, user: AuthUser, touch?: boolean): Promise<"setup" | "unlock" | "ready">;
  unlockSession(token: string): Promise<void>;
  setupPin(userId: string, pin: string, timeoutMinutes?: number): Promise<AuthUser>;
  verifyPin(userId: string, pin: string): Promise<boolean>;
  updatePinSettings(userId: string, timeoutMinutes: number): Promise<AuthUser>;
  exchangeSupabaseGoogleCode(code: string, verifier: string): Promise<AuthSessionResponse>;
  linkSupabaseGoogleCode(user: AuthUser, code: string, verifier: string, password: string): Promise<void>;
}

// A linked password account keeps email recovery. Google-only accounts have
// a generated password and an unprefixed salt until they set a local password.
const LINKED_PASSWORD_SALT_PREFIX = "linked:";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
const SESSION_HASH_PREFIX = "sha256:";

export function hashSessionToken(rawToken: string): string {
  return `${SESSION_HASH_PREFIX}${crypto.createHash("sha256").update(rawToken, "utf8").digest("hex")}`;
}

export function isHashedSessionToken(stored: string): boolean {
  return stored.startsWith(SESSION_HASH_PREFIX) && stored.length === SESSION_HASH_PREFIX.length + 64;
}

function hashPassword(password: string, salt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (error, key) => {
      if (error) reject(error);
      else resolve(key.toString("hex"));
    });
  });
}

async function verifyPassword(password: string, salt: string, storedHex: string): Promise<boolean> {
  const derived = Buffer.from(await hashPassword(password, salt), "hex");
  const expected = Buffer.from(storedHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export class AccountNotFoundError extends Error {}

export class LocalAuthService implements AuthRepository {
  private readonly codes: AuthEmailCodes;

  constructor(
    private readonly db: PayFairDatabase,
    private readonly payfair: PayFairService,
    emailCodeSecret = process.env.AUTH_EMAIL_CODE_SECRET ?? "",
  ) {
    this.codes = new AuthEmailCodes(db, emailCodeSecret);
  }

  public async requestEmailCode(rawEmail: string, purpose: Exclude<EmailCodePurpose,"pin">): Promise<boolean> {
    if (!this.codes.enabled) return false;
    const email = rawEmail.trim().toLowerCase();
    const account = await this.db.db.prepare("SELECT email_verified_at, supabase_user_id, password_salt FROM users WHERE email = ?")
      .get(email) as { email_verified_at: string | null; supabase_user_id: string | null; password_salt: string } | undefined;
    const eligible = purpose === "signup" ? !account : Boolean(account?.email_verified_at && (!account.supabase_user_id || account.password_salt.startsWith(LINKED_PASSWORD_SALT_PREFIX)));
    const code = await this.codes.issue(email, purpose);
    if (eligible && code) {
      // Do not expose account existence or provider response details.
      void sendAccountCode(email, purpose, code).catch(() => {});
    }
    return true;
  }

  public async requestPinCode(user:AuthUser) {
    if (!this.codes.enabled || !await this.emailVerified(user.id)) return false;
    const code = await this.codes.issue(user.email,"pin");
    if (!code) return false;
    return (await sendAccountCode(user.email,"pin",code)).sent;
  }

  public async resetPin(user:AuthUser,code:string,pin:string) {
    if (!/^[0-9]{4}$/.test(pin) || !await this.emailVerified(user.id)) return false;
    if (!await this.codes.consume(user.email,"pin",code)) return false;
    const salt=crypto.randomBytes(16).toString("hex");
    const hash=await hashPassword(pin,salt);
    await this.db.db.transaction(async()=>{
      await this.db.db.lockRow("users",user.id);
      const updated=await this.db.db.prepare("UPDATE users SET pin_hash=?,pin_salt=?,pin_failures=0,pin_blocked_until=0 WHERE id=? AND email=? AND email_verified_at IS NOT NULL")
        .run(hash,salt,user.id,user.email);
      if(!updated.changes) throw new Error("Account changed.");
      await this.db.db.prepare("UPDATE bob_test_wallets SET enabled_session=NULL,revision=? WHERE vault_id=?").run(crypto.randomUUID(),user.vaultId);
      await this.db.db.prepare("DELETE FROM sessions WHERE user_id=?").run(user.id);
    });
    await this.sendAccountAlert(user.id,"App PIN changed","Your PIN changed. PayEven signed out all sessions and stopped XLM Turbo.");
    return true;
  }

  public async resetPassword(rawEmail: string, code: string, password: string): Promise<void> {
    const email = rawEmail.trim().toLowerCase();
    const user = await this.db.db.prepare(
      "SELECT id, supabase_user_id FROM users WHERE email = ? AND email_verified_at IS NOT NULL AND (supabase_user_id IS NULL OR password_salt LIKE ?)"
    ).get(email, LINKED_PASSWORD_SALT_PREFIX + "%") as { id: string; supabase_user_id: string | null } | undefined;
    if (!user || !(await this.codes.consume(email, "reset", code))) throw new Error("Invalid or expired code.");
    await this.db.db.transaction(async () => {
      await this.db.db.lockRow("users", user.id);
      const current = await this.db.db.prepare("SELECT supabase_user_id FROM users WHERE id = ?").get(user.id) as { supabase_user_id: string | null } | undefined;
      if (!current) throw new Error("Invalid or expired code.");
      const salt = (current.supabase_user_id ? LINKED_PASSWORD_SALT_PREFIX : "") + crypto.randomBytes(16).toString("hex");
      await this.db.db.prepare("UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?").run(await hashPassword(password, salt), salt, user.id);
      await this.db.db.prepare("DELETE FROM sessions WHERE user_id = ?").run(user.id);
    });
    await this.sendAccountAlert(user.id, "Password changed", "Your PayEven password was reset and existing sessions were signed out.");
  }

  public async sendAccountAlert(userId: string, title: string, text: string): Promise<void> {
    if (!getEmailProviderStatus().configured) return;
    const recipient = await this.db.db.prepare("SELECT email, name FROM users WHERE id = ? AND email_verified_at IS NOT NULL")
      .get(userId) as { email: string; name: string } | undefined;
    if (recipient) void sendSecurityAlertEmail(recipient.email, recipient.name, title, text).catch(() => {});
  }

  public async emailVerified(userId: string): Promise<boolean> {
    return Boolean(await this.db.db.prepare("SELECT 1 FROM users WHERE id = ? AND email_verified_at IS NOT NULL").get(userId));
  }

  public async signUp(input: {
    username?: string;
    name: string;
    email: string;
    password: string;
    code?: string;
  }): Promise<AuthSessionResponse> {
    const email = input.email.trim().toLowerCase();
    const name = input.name.trim();

    const existing = await this.db.db
      .prepare("SELECT id FROM users WHERE email = ?")
      .get(email) as { id?: string } | undefined;

    if (existing?.id) {
      throw new Error("An account with that email already exists. Try signing in.");
    }
    const username = input.username?.trim().toLowerCase() ?? null;
    if (username && await this.db.db.prepare("SELECT id FROM users WHERE username = ?").get(username)) {
      throw new Error("Username already taken. Choose another username.");
    }
    if (this.codes.enabled && !(await this.codes.consume(email, "signup", input.code ?? ""))) {
      throw new Error("Enter the verification code sent to your email.");
    }

    // Only the explicit demo account gets pre-seeded demo cards/balances.
    // All real user signups start with a clean, empty, isolated vault (₦0, 0 cards, no auto-wallet).
    const vaultSnap =
      email === "demo@payeven.app"
        ? await this.payfair.createDemoVault(name)
        : await this.payfair.createEmptyVault(name);
    const userId = this.db.generateId("usr");
    const salt = crypto.randomBytes(16).toString("hex");
    const passwordHash = await hashPassword(input.password, salt);
    const now = new Date().toISOString();

    await this.db.db
      .prepare(
        `INSERT INTO users (id, name, email, password_hash, password_salt, vault_id, created_at, email_verified_at, username)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(userId, name, email, passwordHash, salt, vaultSnap.vault.id, now, this.codes.enabled ? now : null, username);

    const token = await this.createSession(userId);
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
    const row = await this.db.db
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
      throw new AccountNotFoundError("No account found for that email. Create an account first.");
    }

    if (!await verifyPassword(input.password, row.password_salt, row.password_hash)) {
      throw new Error("Incorrect password. Please try again.");
    }

    const token = await this.createSession(row.id);
    void this.sendAccountAlert(row.id, "New PayEven sign-in", "A new session signed in. If this was not you, change your password.").catch(() => {});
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

  public async getSessionUser(token: string): Promise<AuthUser | null> {
    if (!token) return null;
    const hashed = hashSessionToken(token);
    const row = await this.db.db
      .prepare(
        `SELECT u.id, u.name, u.email, u.vault_id, u.pin_hash, u.pin_timeout_minutes, u.created_at, s.expires_at, s.token AS stored_token
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token = ? OR s.token = ?`
      )
      .get(hashed, token) as
      | {
          id: string;
          name: string;
          email: string;
          vault_id: string;
          pin_hash: string | null;
          pin_timeout_minutes: number | null;
          created_at: string;
          expires_at: string;
          stored_token: string;
        }
      | undefined;

    if (!row) return null;
    if (Date.parse(row.expires_at) < Date.now()) {
      await this.logout(token);
      return null;
    }

    // Lazily migrate legacy plaintext session tokens to SHA-256 hashes in place (CAS guard prevents double-hashing).
    if (row.stored_token === token && !isHashedSessionToken(row.stored_token)) {
      await this.db.db
        .prepare("UPDATE sessions SET token = ? WHERE token = ? AND token NOT LIKE 'sha256:%'")
        .run(hashed, token)
        .catch(() => {});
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

  public async logout(token: string): Promise<void> {
    if (!token) return;
    const hashed = hashSessionToken(token);
    await this.db.db.prepare("DELETE FROM sessions WHERE token = ? OR token = ?").run(hashed, token);
  }

  public async pinAccess(token: string, user: AuthUser, touch = false): Promise<"setup" | "unlock" | "ready"> {
    if (!user.hasPin) return "setup";
    const hashed = hashSessionToken(token);
    const session = await this.db.db.prepare("SELECT token, pin_active_at FROM sessions WHERE token = ? OR token = ?")
      .get(hashed, token) as { token: string; pin_active_at: number | null } | undefined;
    if (session && session.token === token && !isHashedSessionToken(session.token)) {
      await this.db.db
        .prepare("UPDATE sessions SET token = ? WHERE token = ? AND token NOT LIKE 'sha256:%'")
        .run(hashed, token)
        .catch(() => {});
    }
    const now = Date.now();
    if (!session?.pin_active_at ||
        (user.pinTimeoutMinutes && now - session.pin_active_at >= user.pinTimeoutMinutes * 60_000)) {
      return "unlock";
    }
    if (touch) await this.unlockSession(token);
    return "ready";
  }

  public async unlockSession(token: string): Promise<void> {
    const hashed = hashSessionToken(token);
    await this.db.db.prepare("UPDATE sessions SET pin_active_at = ? WHERE token = ? OR token = ?")
      .run(Date.now(), hashed, token);
  }

  /**
   * Idempotently hashes any legacy plaintext session tokens remaining in the database.
   * Uses a compare-and-swap guard so concurrent startups can never double-hash a token.
   */
  public async migrateLegacySessions(): Promise<number> {
    const rows = (await this.db.db
      .prepare("SELECT token FROM sessions WHERE token NOT LIKE 'sha256:%'")
      .all()) as unknown as Array<{ token: string }>;
    let migrated = 0;
    for (const row of rows) {
      if (!row.token || isHashedSessionToken(row.token)) continue;
      const hashed = hashSessionToken(row.token);
      try {
        const res = await this.db.db
          .prepare("UPDATE sessions SET token = ? WHERE token = ? AND token NOT LIKE 'sha256:%'")
          .run(hashed, row.token);
        if (res.changes > 0) migrated += 1;
      } catch {
        // Concurrent migration already inserted/updated the hashed row; remove duplicate legacy row if still present.
        await this.db.db
          .prepare("DELETE FROM sessions WHERE token = ? AND token NOT LIKE 'sha256:%'")
          .run(row.token)
          .catch(() => {});
      }
    }
    return migrated;
  }

  public async setupPin(userId: string, pin: string, timeoutMinutes?: number): Promise<AuthUser> {
    if (!/^\d{4}$/.test(pin)) {
      throw new Error("PIN must be exactly 4 digits.");
    }
    const salt = crypto.randomBytes(16).toString("hex");
    const hash = await hashPassword(pin, salt);
    if (typeof timeoutMinutes === "number") {
      await this.db.db
        .prepare("UPDATE users SET pin_hash = ?, pin_salt = ?, pin_timeout_minutes = ? WHERE id = ? AND pin_hash IS NULL")
        .run(hash, salt, timeoutMinutes, userId);
    } else {
      await this.db.db
        .prepare("UPDATE users SET pin_hash = ?, pin_salt = ? WHERE id = ? AND pin_hash IS NULL")
        .run(hash, salt, userId);
    }
    return await this.getUserByIdOrThrow(userId);
  }

  public async verifyPin(userId: string, pin: string): Promise<boolean> {
    const { valid, failures } = await this.db.db.transaction(async () => {
      await this.db.db.lockRow("users", userId);
      const row = await this.db.db
        .prepare("SELECT pin_hash, pin_salt, pin_failures, pin_blocked_until FROM users WHERE id = ?")
        .get(userId) as { pin_hash: string | null; pin_salt: string | null; pin_failures: number; pin_blocked_until: number } | undefined;
      const now = Date.now();
      if (!row?.pin_hash || !row.pin_salt || row.pin_blocked_until > now) return { valid: false, failures: 0 };
      const valid = await verifyPassword(pin, row.pin_salt, row.pin_hash);
      const failures = valid ? 0 : (row.pin_blocked_until ? 0 : row.pin_failures) + 1;
      await this.db.db.prepare("UPDATE users SET pin_failures = ?, pin_blocked_until = ? WHERE id = ?")
        .run(failures, failures >= 5 ? now + 5 * 60_000 : 0, userId);
      return { valid, failures };
    });
    if (failures >= 5) await this.sendAccountAlert(userId, "PIN temporarily locked", "Too many incorrect PIN attempts. PayEven locked PIN verification for five minutes.");
    return valid;
  }

  public async updatePinSettings(userId: string, timeoutMinutes: number): Promise<AuthUser> {
    await this.db.db
      .prepare("UPDATE users SET pin_timeout_minutes = ? WHERE id = ?")
      .run(timeoutMinutes, userId);
    return await this.getUserByIdOrThrow(userId);
  }

  private async readGoogleIdentity(code: string, verifier: string) {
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

    const { user: supaUser, provider_token } = await res.json() as {
      provider_token?: string;
      user?: {
        id: string;
        email?: string;
        email_confirmed_at?: string;
        identities?: Array<{ provider: string; id?: string }>;
        user_metadata?: { full_name?: string; name?: string };
      };
    };
    const email = supaUser?.email?.trim().toLowerCase();
    if (!email || !supaUser?.id || !supaUser.email_confirmed_at ||
        !supaUser.identities?.some((identity) => identity.provider === "google")) {
      throw new Error("Google did not return a verified identity.");
    }

    return { supaUser, email, providerToken: provider_token };
  }

  // A Supabase email match alone cannot prove which provider authenticated this session.
  private async verifyGoogleMailbox(token: string | undefined, subject: string | undefined, email: string) {
    if (!token || !subject) return false;
    const response = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${token}` },
      redirect: "error",
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) return false;
    const profile = await response.json() as { sub?: string; email?: string; email_verified?: boolean; hd?: string };
    return profile.sub === subject && profile.email_verified === true &&
      profile.email?.trim().toLowerCase() === email &&
      (email.endsWith("@gmail.com") || Boolean(profile.hd?.trim()));
  }

  public async linkSupabaseGoogleCode(user: AuthUser, code: string, verifier: string, password: string): Promise<void> {
    const { supaUser, email } = await this.readGoogleIdentity(code, verifier);
    await this.db.db.transaction(async () => {
      await this.db.db.lockRow("users", user.id);
      const local = await this.db.db.prepare("SELECT email, supabase_user_id, password_hash, password_salt FROM users WHERE id = ?").get(user.id) as {
        email: string; supabase_user_id: string | null; password_hash: string; password_salt: string;
      } | undefined;
      if (!local || local.email !== email) throw new Error("Choose the Google account that matches your PayEven email.");
      if (!await verifyPassword(password, local.password_salt, local.password_hash)) throw new Error("Incorrect PayEven password. Start the link again from Settings.");
      if (local.supabase_user_id === supaUser.id) return;
      if (local.supabase_user_id || await this.db.db.prepare("SELECT id FROM users WHERE supabase_user_id = ?").get(supaUser.id)) {
        throw new Error("This Google sign-in is already linked. Contact PayEven support if you need help.");
      }
      const salt = LINKED_PASSWORD_SALT_PREFIX + crypto.randomBytes(16).toString("hex");
      await this.db.db.prepare(
        "UPDATE users SET supabase_user_id = ?, email_verified_at = COALESCE(email_verified_at, ?), password_salt = ?, password_hash = ? WHERE id = ?"
      ).run(supaUser.id, new Date().toISOString(), salt, await hashPassword(password, salt), user.id);
    });
    await this.sendAccountAlert(user.id, "Google linked to PayEven", "A Google sign-in method was added to your PayEven account.");
  }

  public async exchangeSupabaseGoogleCode(code: string, verifier: string): Promise<AuthSessionResponse> {
    const { supaUser, email, providerToken } = await this.readGoogleIdentity(code, verifier);
    let existing = await this.db.db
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

    type GoogleAccount = NonNullable<typeof existing>;
    // Legacy accounts may predate local email verification. Only Google-owned
    // Gmail addresses can use that path, and an existing PIN is mandatory.
    // A locked session must never enable password recovery or change credentials.
    const alreadyLinked = Boolean(existing);
    if (!existing) {
      const candidate = await this.db.db.prepare(
        "SELECT id, email_verified_at FROM users WHERE email = ? AND supabase_user_id IS NULL AND pin_hash IS NOT NULL"
      ).get(email) as { id: string; email_verified_at: string | null } | undefined;
      const google = supaUser.identities?.find(identity => identity.provider === "google");
      if (candidate && (candidate.email_verified_at || email.endsWith("@gmail.com")) &&
          await this.verifyGoogleMailbox(providerToken, google?.id, email)) {
        existing = await this.db.db.prepare(
          "SELECT * FROM users WHERE id = ? AND email = ? AND supabase_user_id IS NULL AND pin_hash IS NOT NULL"
        ).get(candidate.id, email) as GoogleAccount | undefined;
      }
    }
    if (existing) {
      if (alreadyLinked) {
        await this.db.db.prepare("UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ? AND email = ?")
          .run(new Date().toISOString(), existing.id, email);
      }
      const token = await this.createSession(existing.id);
      void this.sendAccountAlert(existing.id, "New Google sign-in", "A new PayEven session signed in with Google.").catch(() => {});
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

    if ((await this.db.db.prepare("SELECT 1 FROM users WHERE email = ?").get(email))) {
      throw new Error("This email already has a PayEven account. Sign in with your password, then choose Connect Google in Settings.");
    }
    const displayName =
      supaUser.user_metadata?.full_name?.trim() ||
      supaUser.user_metadata?.name?.trim() ||
      email.split("@")[0] ||
      "PayEven Member";
    const vaultSnap = await this.payfair.createEmptyVault(displayName);
    const userId = this.db.generateId("usr");
    const salt = crypto.randomBytes(16).toString("hex");
    const randomPw = crypto.randomBytes(24).toString("hex");
    const passwordHash = await hashPassword(randomPw, salt);
    const now = new Date().toISOString();

    await this.db.db
      .prepare(
        `INSERT INTO users (id, name, email, password_hash, password_salt, vault_id, created_at, supabase_user_id, email_verified_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(userId, displayName, email, passwordHash, salt, vaultSnap.vault.id, now, supaUser.id, now);

    const token = await this.createSession(userId);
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

  private async getUserByIdOrThrow(userId: string): Promise<AuthUser> {
    const row = await this.db.db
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

  private async createSession(userId: string): Promise<string> {
    const token = crypto.randomBytes(32).toString("hex");
    const storedToken = hashSessionToken(token);
    const now = new Date();
    const expires = new Date(now.getTime() + SESSION_TTL_MS);
    await this.db.db
      .prepare(
        `INSERT INTO sessions (token, user_id, created_at, expires_at)
         VALUES (?, ?, ?, ?)`
      )
      .run(storedToken, userId, now.toISOString(), expires.toISOString());
    return token;
  }
}
