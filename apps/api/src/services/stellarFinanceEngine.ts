import crypto from "node:crypto";
import { StrKey } from "@stellar/stellar-sdk";
import type { WalletReserveSnapshot } from "@payfair/shared";

/**
 * Deterministic native Stellar XLM financial engine.
 * All monetary amounts are strictly integer stroops (1 XLM = 10,000,000 stroops).
 * Floating-point arithmetic is never used for settlement or balance calculations.
 */
export const STROOPS_PER_XLM = 10_000_000n;
export const DEFAULT_BASE_FEE_STROOPS = 100n;
export const DEFAULT_BASE_RESERVE_STROOPS = 5_000_000n; // 0.5 XLM per reserve entry
export const MIN_ACCOUNT_RESERVE_ENTRIES = 2n; // 1.0 XLM minimum account reserve
export const MAX_STROOPS = 1_000_000_000_000n * STROOPS_PER_XLM;
export const INTERNAL_ACCOUNTING_DISCLOSURE =
  "Internal project accounting allocation. Funds remain in your primary Stellar Testnet account until you explicitly sign and submit a transaction.";

export function parseXlmToStroops(raw: string): bigint {
  const cleaned = raw.trim().replace(/,/g, "");
  if (!cleaned) throw new Error("Enter an XLM amount.");
  if (cleaned.startsWith("-")) throw new Error("Amount must be positive.");
  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) {
    throw new Error("Enter a valid numeric XLM amount (e.g. 50 or 12.5).");
  }
  const [wholePart, fracPart = ""] = cleaned.split(".");
  if (fracPart.length > 7) {
    throw new Error("XLM supports at most 7 decimal places (1 stroop = 0.0000001 XLM).");
  }
  const stroops = BigInt(wholePart) * STROOPS_PER_XLM + BigInt(fracPart.padEnd(7, "0"));
  if (stroops <= 0n) throw new Error("Amount must be greater than 0 XLM.");
  if (stroops > MAX_STROOPS) throw new Error("Amount exceeds the supported range.");
  return stroops;
}

export function parseNonNegativeXlmToStroops(raw: string): bigint {
  const cleaned = raw.trim().replace(/,/g, "");
  if (/^0+(?:\.0{1,7})?$/.test(cleaned)) return 0n;
  return parseXlmToStroops(cleaned);
}

export function parseStroopsString(raw: string | null | undefined): bigint {
  if (!raw) return 0n;
  const trimmed = raw.trim();
  if (!/^-?\d+$/.test(trimmed)) throw new Error("Corrupted stroop amount in storage.");
  return BigInt(trimmed);
}

export function formatStroopsToXlm(stroops: bigint): string {
  const negative = stroops < 0n;
  const abs = negative ? -stroops : stroops;
  const whole = abs / STROOPS_PER_XLM;
  const frac = (abs % STROOPS_PER_XLM).toString().padStart(7, "0").replace(/0+$/, "");
  const formattedWhole = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const base = frac ? `${formattedWhole}.${frac}` : formattedWhole;
  return negative ? `-${base}` : base;
}

/** Exact Stellar SDK 7-decimal string without commas (e.g. "50.0000000"). */
export function formatStroopsToStellarAmount(stroops: bigint): string {
  if (stroops <= 0n) throw new Error("Stellar payment amount must be positive.");
  const whole = stroops / STROOPS_PER_XLM;
  const frac = (stroops % STROOPS_PER_XLM).toString().padStart(7, "0");
  return `${whole.toString()}.${frac}`;
}

export function calculatePercentageStroops(baseStroops: bigint, percentRaw: string): bigint {
  if (baseStroops < 0n) throw new Error("Base amount cannot be negative.");
  const cleaned = percentRaw.trim().replace(/%$/, "");
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) {
    throw new Error("Enter a percentage between 0.01% and 100%.");
  }
  const [whole, frac = ""] = cleaned.split(".");
  const bps = BigInt(whole) * 100n + BigInt(frac.padEnd(2, "0"));
  if (bps <= 0n || bps > 10_000n) {
    throw new Error("Percentage must be greater than 0% and at most 100%.");
  }
  return (baseStroops * bps) / 10_000n;
}

export function validateStellarRecipientAddress(address: string): string {
  const trimmed = address.trim();
  if (!StrKey.isValidEd25519PublicKey(trimmed)) {
    throw new Error(`Invalid Stellar public address: "${trimmed || "(empty)"}". Addresses must start with G and be 56 characters.`);
  }
  return trimmed;
}

export function assertSupportedSettlementAsset(asset: string): "XLM" {
  const normalized = asset.trim().toUpperCase();
  if (normalized !== "XLM" && normalized !== "STELLAR") {
    throw new Error(`Asset "${asset}" is not supported for Stellar Testnet settlement in this edition. Only native XLM is supported.`);
  }
  return "XLM";
}

export function computeWalletSpendable(params: {
  totalStroops: bigint;
  subentryCount?: number;
  numSponsoring?: number;
  numSponsored?: number;
  sellingLiabilitiesStroops?: bigint;
  pendingReservationsStroops?: bigint;
  baseReserveStroops?: bigint;
  baseFeeStroops?: bigint;
  maxFeeStroops?: bigint;
  sequence?: string;
}): WalletReserveSnapshot {
  const subentryCount = Math.max(0, Math.floor(params.subentryCount ?? 0));
  const numSponsoring = Math.max(0, Math.floor(params.numSponsoring ?? 0));
  const numSponsored = Math.max(0, Math.floor(params.numSponsored ?? 0));
  const baseReserve = params.baseReserveStroops ?? DEFAULT_BASE_RESERVE_STROOPS;
  const minAccountReserve = MIN_ACCOUNT_RESERVE_ENTRIES * baseReserve;
  // Exact Stellar protocol formula: (2 + subentries + num_sponsoring - num_sponsored) * baseReserve
  const netSubentryEntries = BigInt(subentryCount + numSponsoring - numSponsored);
  const effectiveEntries =
    MIN_ACCOUNT_RESERVE_ENTRIES + netSubentryEntries > MIN_ACCOUNT_RESERVE_ENTRIES
      ? MIN_ACCOUNT_RESERVE_ENTRIES + netSubentryEntries
      : MIN_ACCOUNT_RESERVE_ENTRIES;
  const totalReserve = effectiveEntries * baseReserve;
  const subentryReserve = totalReserve > minAccountReserve ? totalReserve - minAccountReserve : 0n;
  const liabilities = params.sellingLiabilitiesStroops ?? 0n;
  const pending = params.pendingReservationsStroops ?? 0n;
  const locked = totalReserve + liabilities + pending;
  const spendable = params.totalStroops > locked ? params.totalStroops - locked : 0n;

  return {
    totalStroops: params.totalStroops.toString(),
    baseReserveStroops: minAccountReserve.toString(),
    subentryCount,
    numSponsoring,
    numSponsored,
    subentryReserveStroops: subentryReserve.toString(),
    sellingLiabilitiesStroops: liabilities.toString(),
    pendingReservationsStroops: pending.toString(),
    spendableStroops: spendable.toString(),
    totalXlm: formatStroopsToXlm(params.totalStroops),
    reserveXlm: formatStroopsToXlm(totalReserve),
    spendableXlm: formatStroopsToXlm(spendable),
    baseFeeStroops: params.baseFeeStroops?.toString(),
    maxFeeStroops: params.maxFeeStroops?.toString(),
    sequence: params.sequence,
  };
}

export interface DraftRecipientInput {
  collaboratorId?: string | null;
  name: string;
  stellarAddress: string;
  amountStroops: bigint;
}

export interface DraftCalculationResult {
  totalStroops: bigint;
  estimatedFeeStroops: bigint;
  totalWithFeeStroops: bigint;
  spendableStroops: bigint;
  remainingAfterStroops: bigint;
  shortfallStroops: bigint;
}

export function evaluatePayoutDraft(params: {
  recipients: DraftRecipientInput[];
  spendableStroops: bigint;
  baseFeePerOpStroops?: bigint;
}): DraftCalculationResult {
  if (params.recipients.length === 0) {
    throw new Error("A payout draft requires at least one recipient.");
  }
  if (params.recipients.length > 100) {
    throw new Error("A classic Stellar batch transaction supports at most 100 operations.");
  }

  const seenAddresses = new Set<string>();
  const seenNames = new Set<string>();
  let totalStroops = 0n;

  for (const r of params.recipients) {
    const addr = validateStellarRecipientAddress(r.stellarAddress);
    if (r.amountStroops <= 0n) {
      throw new Error(`Amount for ${r.name} must be greater than 0 XLM.`);
    }
    if (seenAddresses.has(addr)) {
      throw new Error(`Duplicate recipient address detected (${addr.slice(0, 6)}…${addr.slice(-4)}). Combine or remove the duplicate.`);
    }
    const nameKey = r.name.trim().toLowerCase();
    if (seenNames.has(nameKey)) {
      throw new Error(`Duplicate recipient "${r.name}" in the same draft. Remove or merge the duplicate.`);
    }
    seenAddresses.add(addr);
    seenNames.add(nameKey);
    totalStroops += r.amountStroops;
  }

  const feePerOp = params.baseFeePerOpStroops ?? DEFAULT_BASE_FEE_STROOPS;
  const estimatedFeeStroops = BigInt(params.recipients.length) * feePerOp;
  const totalWithFeeStroops = totalStroops + estimatedFeeStroops;
  const spendableStroops = params.spendableStroops < 0n ? 0n : params.spendableStroops;

  const shortfallStroops =
    totalWithFeeStroops > spendableStroops ? totalWithFeeStroops - spendableStroops : 0n;
  const remainingAfterStroops =
    spendableStroops >= totalWithFeeStroops ? spendableStroops - totalWithFeeStroops : 0n;

  return {
    totalStroops,
    estimatedFeeStroops,
    totalWithFeeStroops,
    spendableStroops,
    remainingAfterStroops,
    shortfallStroops,
  };
}

export function computeDraftApprovalHash(params: {
  vaultId: string;
  projectId: string;
  draftId: string;
  version: number;
  asset: "XLM";
  estimatedFeeStroops: bigint;
  recipients: Array<{ name: string; stellarAddress: string; amountStroops: bigint }>;
}): string {
  const payload = JSON.stringify({
    network: "STELLAR_TESTNET",
    vaultId: params.vaultId,
    projectId: params.projectId,
    draftId: params.draftId,
    version: params.version,
    asset: params.asset,
    estimatedFeeStroops: params.estimatedFeeStroops.toString(),
    recipients: params.recipients.map((r) => ({
      name: r.name,
      stellarAddress: r.stellarAddress,
      amountStroops: r.amountStroops.toString(),
    })),
  });
  return crypto.createHash("sha256").update(payload).digest("hex");
}
