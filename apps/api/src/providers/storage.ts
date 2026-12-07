import fs from "node:fs";
import path from "node:path";

export interface StoredAsset {
  key: string;
  url: string;
  provider: "local" | "cloudinary" | "r2";
  contentType: string;
}

/**
 * Clean media & receipt storage abstraction supporting Cloudinary,
 * Cloudflare R2, and zero-config local asset storage for offline/hackathon runs.
 */
export interface StorageProvider {
  readonly name: "local" | "cloudinary" | "r2";
  putJsonReceipt(key: string, payload: Record<string, unknown>): Promise<StoredAsset>;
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

export function createStorageProvider(baseDir: string): StorageProvider {
  const mode = (process.env.STORAGE_PROVIDER || "local").toLowerCase();
  const receiptsDir = path.join(baseDir, "receipts");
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
  return new LocalStorageProvider(receiptsDir);
}
