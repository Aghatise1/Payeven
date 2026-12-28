export type PayoutDraftStatus = "DRAFT" | "APPROVED_FOR_SIGNING" | "CANCELLED";

export type ProjectAllocationKind =
  | "INCOME_ALLOCATION"
  | "SAVINGS_RESERVE"
  | "SAVINGS_DRAFT"
  | "PAYOUT_DEDUCTION";

export type ProjectAllocationStatus = "RECORDED" | "DRAFT_UNEXECUTED";

export interface ProjectRecord {
  id: string;
  vaultId: string;
  name: string;
  clientName: string | null;
  notes: string | null;
  allocatedStroops: string;
  savingsAllocatedStroops: string;
  committedStroops: string;
  availableStroops: string;
  allocatedXlm: string;
  savingsAllocatedXlm: string;
  committedXlm: string;
  availableXlm: string;
  accountingDisclosure: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectCollaborator {
  id: string;
  vaultId: string;
  projectId: string;
  name: string;
  role: string | null;
  stellarAddress: string;
  verified: boolean;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectAllocationEntry {
  id: string;
  vaultId: string;
  projectId: string;
  kind: ProjectAllocationKind;
  amountStroops: string;
  amountXlm: string;
  status: ProjectAllocationStatus;
  note: string;
  createdAt: string;
}

export interface PayoutDraftRecipient {
  id: string;
  draftId: string;
  collaboratorId: string | null;
  name: string;
  stellarAddress: string;
  amountStroops: string;
  amountXlm: string;
  verified: boolean;
}

export interface WalletReserveSnapshot {
  assets?: Array<{ code: string; issuer: string; balance: string }>;
  totalStroops: string;
  baseReserveStroops: string;
  subentryCount: number;
  numSponsoring: number;
  numSponsored: number;
  subentryReserveStroops: string;
  sellingLiabilitiesStroops: string;
  pendingReservationsStroops: string;
  spendableStroops: string;
  totalXlm: string;
  reserveXlm: string;
  spendableXlm: string;
  baseFeeStroops?: string;
  maxFeeStroops?: string;
  sequence?: string;
}

export type PayoutAttemptStatus =
  | "PREPARED"
  | "SUBMITTED_PENDING"
  | "CONFIRMED"
  | "FAILED"
  | "REJECTED"
  | "EXPIRED";

export interface VerifiedPaymentOperation {
  operationId: string;
  from: string;
  to: string;
  recipientName: string;
  asset: "XLM";
  amountStroops: string;
  amountXlm: string;
}

export interface PayoutAttemptRecord {
  id: string;
  vaultId: string;
  projectId: string;
  draftId: string;
  draftVersion: number;
  approvalHash: string;
  network: "STELLAR_TESTNET";
  sourceAccount: string;
  expectedTxHash: string;
  unsignedXdr: string;
  memoText: string;
  maxFeeStroops: string;
  maxFeeXlm: string;
  chargedFeeStroops: string | null;
  chargedFeeXlm: string | null;
  sequence: string;
  timeBoundsMax: number;
  status: PayoutAttemptStatus;
  submittedTxHash: string | null;
  ledger: number | null;
  explorerUrl: string | null;
  verifiedOperations: VerifiedPaymentOperation[];
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ProjectInvoiceStatus = "OPEN" | "PAID" | "CANCELLED";

export interface ProjectInvoiceRecord {
  id: string;
  vaultId: string;
  projectId: string;
  projectName: string;
  reference: string;
  destinationAddress: string;
  asset: "XLM";
  amountStroops: string;
  amountXlm: string;
  clientLabel: string | null;
  description: string | null;
  status: ProjectInvoiceStatus;
  matchedTxHash: string | null;
  matchedOperationId: string | null;
  matchedAt: string | null;
  explorerUrl: string | null;
  notificationSent: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PayoutDraft {
  id: string;
  vaultId: string;
  projectId: string;
  projectName: string;
  threadId: string | null;
  version: number;
  status: PayoutDraftStatus;
  asset: "XLM";
  recipients: PayoutDraftRecipient[];
  totalStroops: string;
  totalXlm: string;
  estimatedFeeStroops: string;
  estimatedFeeXlm: string;
  totalWithFeeStroops: string;
  totalWithFeeXlm: string;
  projectAvailableStroops: string;
  projectAvailableXlm: string;
  walletBalanceVerified: boolean;
  walletSpendableStroops: string | null;
  walletSpendableXlm: string | null;
  reservedByOtherDraftsStroops: string;
  reservedByOtherDraftsXlm: string;
  spendableStroops: string;
  spendableXlm: string;
  remainingAfterStroops: string;
  remainingAfterXlm: string;
  shortfallStroops: string;
  shortfallXlm: string;
  unverifiedRecipients: string[];
  canApprove: boolean;
  approvalBlockedReason: string | null;
  matchingApprovalId?: string;
  approvalHash: string | null;
  approvedVersion: number | null;
  approvedAt: string | null;
  accountingDisclosure: string;
  createdAt: string;
  updatedAt: string;
}

export interface BobPreferenceRecord {
  id: string;
  vaultId: string;
  projectId: string | null;
  key: string;
  value: string;
  sensitive: boolean;
  confirmed: boolean;
  createdAt: string;
  updatedAt: string;
}
