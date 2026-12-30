export interface StellarAllowanceDraft {
  recipient?: string;
  paymentAmount?: string;
  intervalDays?: number;
}

export interface StellarAllowanceTerms {
  owner: string;
  agent: string;
  recipient: string;
  paymentAmount: string;
  totalBudget: string;
  firstDue: number;
  intervalSeconds: number;
  expiresAt: number;
}

export interface StellarAllowanceState extends StellarAllowanceTerms {
  contractId: string;
  spent: string;
  balance: string;
  nextDue: number;
  nextSequence: string;
  revoked: boolean;
}

export type StellarAllowanceRequest =
  | { action: "create"; terms: StellarAllowanceTerms }
  | { action: "fund" | "withdraw"; contractId: string; amount: string; signer: string }
  | { action: "pay" | "revoke"; contractId: string; signer: string };

export interface StellarPreparedAllowance {
  id: string;
  hash: string;
  contractId: string;
  action: StellarAllowanceRequest["action"];
  signer: string;
  unsignedXdr: string;
  feeXlm: string;
  expiresAt: number;
}

export interface StellarAllowanceConfirmation {
  status: "pending" | "confirmed" | "failed" | "expired" | "unknown";
  hash: string;
  ledger?: number;
  receiptUrl?: string | null;
  ledgerRecorded?: boolean;
}

export interface StellarAllowanceEventRecord {
  txHash: string;
  contractId: string;
  action: StellarAllowanceRequest["action"];
  signer: string;
  amountXlm: string | null;
  status: StellarAllowanceConfirmation["status"];
  ledger: number | null;
  expiresAt: number;
  receiptUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StellarAllowanceRecordsResponse {
  contracts: string[];
  events: StellarAllowanceEventRecord[];
}
