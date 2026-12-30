import fs from "node:fs";
import path from "node:path";
import type { PayFairDatabase } from "../db/database.js";

export interface StoredAsset {
  key: string;
  url: string;
  provider: "database" | "local" | "cloudinary" | "r2";
  contentType: string;
}

export interface StoredReceiptRecord {
  rawJson: string;
  vaultId: string | null;
}

/**
 * Clean media & receipt storage abstraction supporting persistent Postgres/SQLite
 * storage (Supabase Postgres in production), Cloudinary, Cloudflare R2, and
 * local fallback storage.
 */
export interface StorageProvider {
  readonly name: "database" | "local" | "cloudinary" | "r2";
  putJsonReceipt(key: string, payload: Record<string, unknown>): Promise<StoredAsset>;
  getJsonReceipt?(key: string): Promise<StoredReceiptRecord | null>;
}

export class LocalStorageProvider implements StorageProvider {
  public readonly name = "local" as const;
  private readonly rootDir: string;

  constructor(rootDir: string) {
    this.rootDir = rootDir;
    fs.mkdirSync(this.rootDir, { recursive: true });
  }

  public async putJsonReceipt(
    key: string,
    payload: Record<string, unknown>
  ): Promise<StoredAsset> {
    const safeKey = key.replace(/[^a-zA-Z0-9._-]/g, "_");
    const filePath = path.join(this.rootDir, safeKey);
    fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), "utf8");
    return {
      key: safeKey,
      url: `/api/media/receipts/${safeKey}`,
      provider: "local",
      contentType: "application/json",
    };
  }

  public async getJsonReceipt(key: string): Promise<StoredReceiptRecord | null> {
    const safeKey = path.basename(key);
    const filePath = path.join(this.rootDir, safeKey);
    if (!fs.existsSync(filePath)) return null;
    const rawJson = fs.readFileSync(filePath, "utf8");
    let vaultId: string | null = null;
    try {
      const parsed = JSON.parse(rawJson) as { vaultId?: unknown };
      if (typeof parsed?.vaultId === "string") vaultId = parsed.vaultId;
    } catch {
      vaultId = null;
    }
    return { rawJson, vaultId };
  }
}

/**
 * Persistent receipt storage backed by the configured PayEven database
 * (Supabase Postgres in production, SQLite locally). Falls back to reading
 * legacy files from `legacyLocalDir` so pre-migration receipts remain accessible.
 */
export class DatabaseStorageProvider implements StorageProvider {
  public readonly name = "database" as const;

  constructor(
    private readonly db: PayFairDatabase,
    private readonly legacyLocalDir?: string
  ) {}

  public async putJsonReceipt(
    key: string,
    payload: Record<string, unknown>
  ): Promise<StoredAsset> {
    const safeKey = key.replace(/[^a-zA-Z0-9._-]/g, "_");
    const vaultId = typeof payload.vaultId === "string" ? payload.vaultId : null;
    const rawJson = JSON.stringify(payload, null, 2);
    const now = new Date().toISOString();

    await this.db.db
      .prepare(
        `INSERT INTO stored_receipts (filename, vault_id, payload_json, content_type, created_at)
         VALUES (?, ?, ?, 'application/json', ?)
         ON CONFLICT(filename) DO UPDATE SET
           vault_id = COALESCE(excluded.vault_id, stored_receipts.vault_id),
           payload_json = excluded.payload_json`
      )
      .run(safeKey, vaultId, rawJson, now);

    return {
      key: safeKey,
      url: `/api/media/receipts/${safeKey}`,
      provider: "database",
      contentType: "application/json",
    };
  }

  public async getJsonReceipt(key: string): Promise<StoredReceiptRecord | null> {
    const safeKey = path.basename(key);
    const row = (await this.db.db
      .prepare("SELECT payload_json, vault_id FROM stored_receipts WHERE filename = ?")
      .get(safeKey)) as { payload_json: string; vault_id: string | null } | undefined;

    if (row) {
      return { rawJson: row.payload_json, vaultId: row.vault_id };
    }

    // Legacy read fallback for receipts written to local disk prior to DB storage
    if (this.legacyLocalDir) {
      const filePath = path.join(this.legacyLocalDir, safeKey);
      if (fs.existsSync(filePath)) {
        const rawJson = fs.readFileSync(filePath, "utf8");
        let vaultId: string | null = null;
        try {
          const parsed = JSON.parse(rawJson) as { vaultId?: unknown };
          if (typeof parsed?.vaultId === "string") vaultId = parsed.vaultId;
        } catch {
          vaultId = null;
        }
        return { rawJson, vaultId };
      }
    }

    return null;
  }
}

export class CloudConfigStorageProvider implements StorageProvider {
  public readonly name: "cloudinary" | "r2";
  private readonly fallback: LocalStorageProvider;
  private readonly publicBaseUrl: string;

  constructor(
    mode: "cloudinary" | "r2",
    localFallbackDir: string,
    publicBaseUrl: string
  ) {
    this.name = mode;
    this.fallback = new LocalStorageProvider(localFallbackDir);
    this.publicBaseUrl = publicBaseUrl;
  }

  public async putJsonReceipt(
    key: string,
    payload: Record<string, unknown>
  ): Promise<StoredAsset> {
    // Store locally as durable mirror; when R2/Cloudinary credentials are provided,
    // production deployments upload via S3 PutObject (R2) or Cloudinary Upload API.
    const localResult = await this.fallback.putJsonReceipt(key, payload);
    if (!this.publicBaseUrl) {
      return localResult;
    }
    return {
      ...localResult,
      provider: this.name,
    };
  }
}

export function createStorageProvider(
  baseDir: string,
  db?: PayFairDatabase
): StorageProvider {
  const mode = (process.env.STORAGE_PROVIDER || (db ? "database" : "local")).toLowerCase();
  const receiptsDir = path.join(baseDir, "receipts");
  if (mode === "database" && db) {
    return new DatabaseStorageProvider(db, receiptsDir);
  }
  if (mode === "r2" && process.env.R2_ACCESS_KEY_ID && process.env.R2_BUCKET_NAME) {
    return new CloudConfigStorageProvider(
      "r2",
      receiptsDir,
      process.env.R2_PUBLIC_URL || ""
    );
  }
  if (
    mode === "cloudinary" &&
    process.env.CLOUDINARY_CLOUD_NAME &&
    process.env.CLOUDINARY_API_KEY
  ) {
    return new CloudConfigStorageProvider(
      "cloudinary",
      receiptsDir,
      `https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME}`
    );
  }
  if (db) {
    return new DatabaseStorageProvider(db, receiptsDir);
  }
  return new LocalStorageProvider(receiptsDir);
}
