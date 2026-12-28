import crypto from "node:crypto";
import type { PayFairDatabase } from "../db/database.js";

const ENCRYPTED_PREFIX = "enc:v1:";
const IV_BYTES = 12;
const KEY_BYTES = 32;
const KEY_DERIVATION_SALT = "payeven-wallet-kms-v1";
const DEV_FALLBACK_SEED = "payeven-local-dev-wallet-key-do-not-use-in-prod";

let warnedDevFallback = false;

function normalizeKeyMaterial(raw: string): Buffer {
  const trimmed = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, "hex");
  }
  if (/^[A-Za-z0-9+/=]{43,44}$/.test(trimmed)) {
    const decoded = Buffer.from(trimmed, "base64");
    if (decoded.length === KEY_BYTES) return decoded;
  }
  return crypto.scryptSync(trimmed, KEY_DERIVATION_SALT, KEY_BYTES);
}

function loadEncryptionKeys(): { primary: Buffer; fallbacks: Buffer[] } {
  const primaryEnv = process.env.PAYEVEN_WALLET_ENCRYPTION_KEY?.trim();
  const isProd = process.env.NODE_ENV === "production";

  let primary: Buffer;
  if (primaryEnv) {
    if (isProd && primaryEnv.length < 16) {
      throw new Error(
        "PAYEVEN_WALLET_ENCRYPTION_KEY is too short for production (minimum 16 characters; 64-character hex recommended)."
      );
    }
    primary = normalizeKeyMaterial(primaryEnv);
  } else if (isProd) {
    throw new Error(
      "PAYEVEN_WALLET_ENCRYPTION_KEY is required in production to protect stored wallet secrets."
    );
  } else {
    if (!warnedDevFallback && process.env.NODE_ENV !== "test") {
      warnedDevFallback = true;
      console.warn(
        "[PayEven Security] PAYEVEN_WALLET_ENCRYPTION_KEY is not set; using local development key. Configure a 32-byte hex key in production."
      );
    }
    primary = normalizeKeyMaterial(DEV_FALLBACK_SEED);
  }

  const prevEnv = process.env.PAYEVEN_WALLET_ENCRYPTION_PREVIOUS_KEYS?.trim();
  const fallbacks = prevEnv
    ? prevEnv
        .split(",")
        .map((k) => k.trim())
        .filter(Boolean)
        .map(normalizeKeyMaterial)
    : [];

  return { primary, fallbacks };
}

export function isEncryptedWalletSecret(value: string | null | undefined): boolean {
  return typeof value === "string" && value.startsWith(ENCRYPTED_PREFIX);
}

/**
 * Encrypts a wallet secret with AES-256-GCM and binds it to an authenticated context (AAD)
 * so ciphertexts cannot be transplanted across vaults or chains.
 */
export function encryptWalletSecret(plaintext: string, aad: string, dedicatedKey?: Buffer): string {
  if (!plaintext) return plaintext;
  if (isEncryptedWalletSecret(plaintext)) return plaintext;
  const primary = dedicatedKey ?? loadEncryptionKeys().primary;
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv("aes-256-gcm", primary, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${ENCRYPTED_PREFIX}${iv.toString("base64url")}:${tag.toString("base64url")}:${ciphertext.toString("base64url")}`;
}

function decryptWithKey(
  key: Buffer,
  iv: Buffer,
  tag: Buffer,
  ciphertext: Buffer,
  aad: string
): string {
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

/**
 * Decrypts an AES-256-GCM encrypted wallet secret.
 * Legacy plaintext values (without the enc:v1: prefix) are returned as-is for
 * safe zero-downtime migration and should be re-encrypted via migratePlaintextWalletSecrets().
 */
export function decryptWalletSecret(
  stored: string | null | undefined,
  aad: string,
  dedicatedKey?: Buffer
): string | null {
  if (!stored) return null;
  if (!isEncryptedWalletSecret(stored)) {
    return stored;
  }

  const payload = stored.slice(ENCRYPTED_PREFIX.length);
  const parts = payload.split(":");
  if (parts.length !== 3) {
    throw new Error("Stored wallet secret is malformed.");
  }

  const iv = Buffer.from(parts[0], "base64url");
  const tag = Buffer.from(parts[1], "base64url");
  const ciphertext = Buffer.from(parts[2], "base64url");
  const { primary, fallbacks } = dedicatedKey ? { primary: dedicatedKey, fallbacks: [] } : loadEncryptionKeys();

  for (const key of [primary, ...fallbacks]) {
    try {
      return decryptWithKey(key, iv, tag, ciphertext, aad);
    } catch {
      // Try next key in rotation list
    }
  }

  throw new Error("Unable to decrypt stored wallet secret with configured encryption keys.");
}

export function vaultSecretAad(vaultId: string, field: "stellar" | "yield"): string {
  return `payeven:vault:${vaultId}:${field}`;
}

export function chainSecretAad(vaultId: string, chainId: string): string {
  return `payeven:wallet_chain:${vaultId}:${chainId}`;
}

/**
 * Preflight check executed BEFORE any database modification.
 * Validates that:
 * 1. A valid encryption key is configured (fail-closed in production).
 * 2. AES-256-GCM round-trip encryption/decryption succeeds.
 * 3. Every existing encrypted wallet secret in `vaults` and `wallet_chains`
 *    can be decrypted with the configured primary or previous keys.
 *
 * If any existing ciphertext fails verification, startup aborts before modifying
 * any database rows to prevent mixed-key corruption.
 */
export async function verifyWalletEncryptionKeyConfiguration(
  db: PayFairDatabase
): Promise<{ checkedCiphertexts: number }> {
  // 1. Validate key presence/strength & round-trip self-test
  const probeAad = "payeven:preflight:self-test";
  const probePlain = "payeven-key-probe";
  const probeEnc = encryptWalletSecret(probePlain, probeAad);
  if (decryptWalletSecret(probeEnc, probeAad) !== probePlain) {
    throw new Error("Wallet encryption self-test failed. Aborting before database modification.");
  }

  let checkedCiphertexts = 0;

  // 2. Verify all existing encrypted vault secrets are readable with configured keys
  const vaultRows = (await db.db
    .prepare(
      "SELECT id, stellar_secret_key, yield_vault_secret_key FROM vaults WHERE stellar_secret_key LIKE 'enc:v1:%' OR yield_vault_secret_key LIKE 'enc:v1:%'"
    )
    .all()) as unknown as Array<{
    id: string;
    stellar_secret_key: string | null;
    yield_vault_secret_key: string | null;
  }>;

  for (const row of vaultRows) {
    if (isEncryptedWalletSecret(row.stellar_secret_key)) {
      try {
        decryptWalletSecret(row.stellar_secret_key, vaultSecretAad(row.id, "stellar"));
        checkedCiphertexts += 1;
      } catch {
        throw new Error(
          `Configured PAYEVEN_WALLET_ENCRYPTION_KEY cannot decrypt existing vault secret for ${row.id}. Aborting before modifying database rows.`
        );
      }
    }
    if (isEncryptedWalletSecret(row.yield_vault_secret_key)) {
      try {
        decryptWalletSecret(row.yield_vault_secret_key, vaultSecretAad(row.id, "yield"));
        checkedCiphertexts += 1;
      } catch {
        throw new Error(
          `Configured PAYEVEN_WALLET_ENCRYPTION_KEY cannot decrypt existing yield secret for ${row.id}. Aborting before modifying database rows.`
        );
      }
    }
  }

  // 3. Verify all existing encrypted chain secrets are readable with configured keys
  const chainRows = (await db.db
    .prepare(
      "SELECT id, vault_id, chain_id, secret_key FROM wallet_chains WHERE secret_key LIKE 'enc:v1:%'"
    )
    .all()) as unknown as Array<{
    id: string;
    vault_id: string;
    chain_id: string;
    secret_key: string | null;
  }>;

  for (const row of chainRows) {
    if (isEncryptedWalletSecret(row.secret_key)) {
      try {
        decryptWalletSecret(row.secret_key, chainSecretAad(row.vault_id, row.chain_id));
        checkedCiphertexts += 1;
      } catch {
        throw new Error(
          `Configured PAYEVEN_WALLET_ENCRYPTION_KEY cannot decrypt existing chain secret for ${row.vault_id}/${row.chain_id}. Aborting before modifying database rows.`
        );
      }
    }
  }

  return { checkedCiphertexts };
}

/**
 * Idempotently migrates any legacy plaintext wallet secrets in `vaults` and `wallet_chains`
 * to AES-256-GCM authenticated ciphertexts using per-column compare-and-swap updates
 * so concurrent startups or interrupted runs can never double-encrypt or lose writes.
 */
export async function migratePlaintextWalletSecrets(
  db: PayFairDatabase
): Promise<{ vaultsMigrated: number; chainsMigrated: number }> {
  // Always verify key configuration and readability of existing ciphertexts BEFORE any write.
  await verifyWalletEncryptionKeyConfiguration(db);

  let vaultsMigrated = 0;
  let chainsMigrated = 0;

  const vaultRows = (await db.db
    .prepare(
      "SELECT id, stellar_secret_key, yield_vault_secret_key FROM vaults WHERE stellar_secret_key IS NOT NULL OR yield_vault_secret_key IS NOT NULL"
    )
    .all()) as unknown as Array<{
    id: string;
    stellar_secret_key: string | null;
    yield_vault_secret_key: string | null;
  }>;

  for (const row of vaultRows) {
    let migratedThisVault = false;

    if (row.stellar_secret_key && !isEncryptedWalletSecret(row.stellar_secret_key)) {
      const encryptedMain = encryptWalletSecret(
        row.stellar_secret_key,
        vaultSecretAad(row.id, "stellar")
      );
      const res = await db.db
        .prepare(
          "UPDATE vaults SET stellar_secret_key = ? WHERE id = ? AND stellar_secret_key = ?"
        )
        .run(encryptedMain, row.id, row.stellar_secret_key);
      if (res.changes > 0) migratedThisVault = true;
    }

    if (row.yield_vault_secret_key && !isEncryptedWalletSecret(row.yield_vault_secret_key)) {
      const encryptedYield = encryptWalletSecret(
        row.yield_vault_secret_key,
        vaultSecretAad(row.id, "yield")
      );
      const res = await db.db
        .prepare(
          "UPDATE vaults SET yield_vault_secret_key = ? WHERE id = ? AND yield_vault_secret_key = ?"
        )
        .run(encryptedYield, row.id, row.yield_vault_secret_key);
      if (res.changes > 0) migratedThisVault = true;
    }

    if (migratedThisVault) vaultsMigrated += 1;
  }

  const chainRows = (await db.db
    .prepare(
      "SELECT id, vault_id, chain_id, secret_key FROM wallet_chains WHERE secret_key IS NOT NULL"
    )
    .all()) as unknown as Array<{
    id: string;
    vault_id: string;
    chain_id: string;
    secret_key: string | null;
  }>;

  for (const row of chainRows) {
    if (!row.secret_key || isEncryptedWalletSecret(row.secret_key)) continue;
    const encrypted = encryptWalletSecret(
      row.secret_key,
      chainSecretAad(row.vault_id, row.chain_id)
    );
    const res = await db.db
      .prepare("UPDATE wallet_chains SET secret_key = ? WHERE id = ? AND secret_key = ?")
      .run(encrypted, row.id, row.secret_key);
    if (res.changes > 0) chainsMigrated += 1;
  }

  return { vaultsMigrated, chainsMigrated };
}
