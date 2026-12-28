export * from "./stellarAllowance.js";
export * from "./projectFinance.js";
import type { StellarAllowanceDraft } from "./stellarAllowance.js";
import type { PayoutDraft } from "./projectFinance.js";
import { z } from "zod";

export * from "./display.js";

export const AutonomyModeSchema = z.enum(["ASK_FIRST", "TURBO"]);
export type AutonomyMode = z.infer<typeof AutonomyModeSchema>;

export const WalletModeSchema = z.enum(["DEMO_FRIENDBOT", "FREIGHTER"]);
export type WalletMode = z.infer<typeof WalletModeSchema>;

export const CardCategorySchema = z.enum([
  "SUBSCRIPTION",
  "BILL",
  "PAYROLL",
  "BATCH",
]);
export type CardCategory = z.infer<typeof CardCategorySchema>;

export const CardStatusSchema = z.enum(["ACTIVE", "AT_RISK", "FROZEN"]);
export type CardStatus = z.infer<typeof CardStatusSchema>;

export const TaskTypeSchema = z.enum([
  "RECURRING_BILL",
  "PEOPLE_PAYOUT",
  "BATCH_REGISTRATION",
]);
export type TaskType = z.infer<typeof TaskTypeSchema>;

export const TaskScheduleSchema = z.enum([
  "MONTHLY_1ST",
  "MONTHLY_28TH",
  "WEEKLY",
  "ONE_TIME",
  "MANUAL",
]);
export type TaskSchedule = z.infer<typeof TaskScheduleSchema>;

export const TaskStatusSchema = z.enum(["ACTIVE", "PAUSED", "COMPLETED"]);
export type TaskStatus = z.infer<typeof TaskStatusSchema>;

export const ProposalActionTypeSchema = z.enum([
  "FREEZE_CARD",
  "SWEEP_TO_YIELD",
  "FREEZE_AND_SWEEP",
  "RUN_TASK",
  "BLOCK_CHARGE",
]);
export type ProposalActionType = z.infer<typeof ProposalActionTypeSchema>;

export const ProposalStatusSchema = z.enum([
  "PENDING_APPROVAL",
  "APPROVED",
  "AUTO_EXECUTED",
  "REJECTED",
]);
export type ProposalStatus = z.infer<typeof ProposalStatusSchema>;

export interface TurboPolicy {
  maxPerTxNgn: number;
  maxMonthlyNgn: number;
  allowedTags: string[];
  signerName: string;
  signedAt: string;
  agreementHash: string;
  stellarTxHash: string | null;
  killSwitchActive: boolean;
}

export interface VaultAccount {
  id: string;
  displayName: string;
  walletMode: WalletMode;
  stellarPublicKey: string;
  yieldVaultPublicKey: string;
  mainBalanceNgn: number;
  mainBalanceXlm: number;
  yieldBalanceNgn: number;
  yieldBalanceXlm: number;
  yieldApy: number;
  estimatedAnnualYieldNgn: number;
  totalSavedNgn: number;
  autonomyMode: AutonomyMode;
  turboPolicy: TurboPolicy | null;
  createdAt: string;
}

export interface ActivitySignal {
  serviceName: string;
  daysInactive: number;
  sessionsLast30d: number;
  lastActiveAt: string;
  connected: boolean;
  source: "CONNECTED_MONITOR" | "WEBHOOK";
}

export interface CheaperAlternative {
  name: string;
  monthlyPriceNgn: number;
  annualSavingsNgn: number;
  note: string;
}

export interface VirtualSubCard {
  id: string;
  vaultId: string;
  slotIndex: number;
  label: string;
  category: CardCategory;
  linkedService: string;
  allowedMerchants: string[];
  tag: string;
  maskedPan: string;
  fullPseudoPan: string;
  last4: string;
  expiry: string;
  cvv: string;
  accentTone: "emerald" | "zinc" | "slate" | "amber" | "rose";
  monthlyBudgetNgn: number;
  allocatedBalanceNgn: number;
  spentThisMonthNgn: number;
  status: CardStatus;
  inactivityThresholdDays: number;
  nextBillingDate: string;
  autoSweepEnabled: boolean;
  isFreeTrial: boolean;
  trialDaysTotal: number | null;
  trialDaysRemaining: number | null;
  cancellationMemo: string | null;
  cheaperAlternative: CheaperAlternative | null;
  activity: ActivitySignal;
  createdAt: string;
}

export interface TaskRecipient {
  name: string;
  identifier: string; // Bank account number, phone number, or JAMB reg phone
  stellarAddress?: string;
  amountNgn: number;
  note?: string;
}

export interface AgentTask {
  id: string;
  vaultId: string;
  title: string;
  tag: string;
  taskType: TaskType;
  linkedCardId: string | null;
  schedule: TaskSchedule;
  recipients: TaskRecipient[];
  totalAmountNgn: number;
  status: TaskStatus;
  lastRunAt: string | null;
  lastTxHash: string | null;
  createdAt: string;
}

export interface AgentProposal {
  id: string;
  vaultId: string;
  actionType: ProposalActionType;
  title: string;
  reasoning: string;
  cardId: string | null;
  taskId: string | null;
  amountNgn: number;
  projectedAnnualYieldNgn: number;
  isFreeTrialAlert?: boolean;
  cheaperAlternative?: CheaperAlternative | null;
  status: ProposalStatus;
  stellarTxHash: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface LedgerTransaction {
  id: string;
  vaultId: string;
  kind:
    | "VAULT_FUND"
    | "CARD_ALLOCATE"
    | "CARD_CHARGE"
    | "CARD_CHARGE_BLOCKED"
    | "YIELD_SWEEP"
    | "BOB_WALLET_SIMULATION"
    | "TASK_BATCH_PAYOUT"
    | "TURBO_AGREEMENT_ANCHOR"
    | "KILL_SWITCH_REVOKE"
    | "AUTOPILOT_ALLOCATE"
    | "AUTOPILOT_RELEASE"
    | "EMERGENCY_RELEASE";
  title: string;
  amountNgn: number;
  amountXlm: number;
  tag: string;
  status: "SETTLED" | "BLOCKED" | "SIMULATED";
  stellarTxHash: string | null;
  stellarExplorerUrl: string | null;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface AutopilotAllocation {
  taskId: string;
  allocatedNgn: number;
  allocatedKobo: number;
  updatedAt: string;
}

export type AutopilotAuthorisationStatus =
  | "ACTIVE"
  | "REVOKED"
  | "EXPIRED"
  | "NEEDS_REAPPROVAL";

export interface AutopilotAuthorisation {
  id: string;
  taskId: string;
  maxAmountNgn: number;
  recurrence: TaskSchedule;
  recipientSummary: string;
  expiresAt: string;
  status: AutopilotAuthorisationStatus;
  approvedAt: string;
  revokedAt: string | null;
  revokedReason: string | null;
}

export interface AutopilotState {
  reserveNgn: number;
  reserveKobo: number;
  allocatedTotalNgn: number;
  allocatedTotalKobo: number;
  allocations: AutopilotAllocation[];
  authorisations: AutopilotAuthorisation[];
}

export interface EmergencyBillItem {
  taskId: string;
  title: string;
  tag: string;
  schedule: TaskSchedule;
  amountNgn: number;
  allocatedNgn: number;
  essential: boolean;
  reason?: string;
}

export interface EmergencyModePreview {
  protectedBills: EmergencyBillItem[];
  eligibleBills: EmergencyBillItem[];
  pausedBills: Array<EmergencyBillItem & { pausedAt: string; releasedNgn: number }>;
  totalReleasableNgn: number;
  disclaimer: string;
}

export interface WeeklyReportSettings {
  enabled: boolean;
  timezone: string;
  dayOfWeek: number;
  hourLocal: number;
  emailVerified: boolean;
  lastSentWeek: string | null;
  lastSentAt: string | null;
  lastStatus: string | null;
}

export const MAX_BOB_MESSAGE_LENGTH = 20_000;

export type BobBillsAction =
  | { label: string; kind: "airtime" }
  | { label: string; kind: "review_bill"; bill: { title: string; amountNgn: string | null; schedule: TaskSchedule | null } };

export type BobWalletDraft =
  | { kind: "buy"; coin: string; symbol: string; network: string; contract: string; amountUsd: number; units: number; funding?: { symbol: string; units: number } }
  | { kind: "send"; network: string; recipients: string[]; amountUsd: number };

export type BobChatAction =
  | { label: string; kind: "scan" | "topup" | "cards" | "bills" | "yield" | "alerts" | "approve_first" }
  | { label: string; kind: "stellar_allowance"; draft: StellarAllowanceDraft }
  | { label: string; kind: "review_project_draft"; draftId: string; draft: PayoutDraft }
  | BobBillsAction
  | { label: string; kind: "buy_coin"; contract: string; token: string }
  | { label: string; kind: "review_wallet"; draft: BobWalletDraft; token: string; amountNgn: number };

export interface BobChatReply {
  text: string;
  actions: BobChatAction[];
  draft?: BobRequestDraft;
}

export type BobRequestDraft =
  | { kind: "virtual_card"; label: string | null; budgetNgn: string | null }
  | {
      kind: "payout";
      rail: "ngn_bank" | "stellar" | null;
      asset: "NGN" | "XLM" | "USDC" | null;
      cadence: "once" | "monthly";
      recipients: Array<{ destination: string; amount: string | null }>;
    };

export interface SimulatedAsset {
  symbol: string;
  name: string;
  contract: string;
  units: number;
}

export interface DashboardSnapshot {
  autopilotBufferKobo?: number;
  autopilot?: AutopilotState;
  weeklyReport?: WeeklyReportSettings;
  simulatedAssets?: SimulatedAsset[];
  simulatedHistory?: LedgerTransaction[];
  vault: VaultAccount;
  cards: VirtualSubCard[];
  tasks: AgentTask[];
  proposals: AgentProposal[];
  transactions: LedgerTransaction[];
  systemMeta: {
    stellarNetwork: "TESTNET";
    cardIssuerProvider: string;
    storageProvider: string;
    aiProvider: string;
    maxSubCards: number;
    sorobanContractPath: string;
  };
}

// --- Request Validation Schemas ---

export const CreateSubCardSchema = z.object({
  label: z.string().min(2).max(40),
  category: CardCategorySchema,
  linkedService: z.string().min(2).max(40),
  allowedMerchants: z
    .array(z.string().trim().min(1).max(40))
    .max(12)
    .optional(),
  tag: z.string().min(2).max(30),
  monthlyBudgetNgn: z.number().min(500).max(50_000_000),
  initialAllocationNgn: z.number().min(0).max(50_000_000),
  inactivityThresholdDays: z.number().int().min(3).max(90).default(14),
  autoSweepEnabled: z.boolean().default(true),
  isFreeTrial: z.boolean().default(false),
  trialDaysTotal: z.number().int().min(1).max(60).nullable().optional(),
  trialDaysRemaining: z.number().int().min(0).max(60).nullable().optional(),
});

export const UpdateCardMerchantsSchema = z.object({
  allowedMerchants: z.array(z.string().trim().min(1).max(40)).min(1).max(12),
});

export const UpdateActivitySchema = z.object({
  daysInactive: z.number().int().min(0).max(180),
  sessionsLast30d: z.number().int().min(0).max(300).optional(),
});

export const SimulateChargeSchema = z.object({
  merchant: z.string().min(2).max(60),
  amountNgn: z.number().positive().max(50_000_000),
});

export const CreateTaskSchema = z.object({
  title: z.string().min(2).max(80),
  tag: z.string().min(2).max(30),
  taskType: TaskTypeSchema,
  linkedCardId: z.string().nullable().optional(),
  schedule: TaskScheduleSchema,
  recipients: z
    .array(
      z.object({
        name: z.string().min(1).max(80),
        identifier: z.string().min(3).max(80),
        stellarAddress: z.string().optional(),
        amountNgn: z.number().positive().max(50_000_000).multipleOf(0.01),
        note: z.string().max(120).optional(),
      })
    )
    .min(1)
    .max(50),
});

export const ParseBatchListSchema = z.object({
  rawText: z.string().min(5).max(10_000),
  taskType: TaskTypeSchema.default("BATCH_REGISTRATION"),
  defaultAmountNgn: z.number().positive().default(7700),
});

export const SignTurboAgreementSchema = z.object({
  signerName: z.string().min(2).max(80),
  maxPerTxNgn: z.number().min(1000).max(50_000_000),
  maxMonthlyNgn: z.number().min(5000).max(200_000_000),
  allowedTags: z.array(z.string().min(1)).min(1),
  acceptedRiskDisclosure: z.literal(true),
});

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  vaultId: string;
  hasPin: boolean;
  pinTimeoutMinutes: number;
  createdAt: string;
}

export interface AuthSessionResponse {
  token: string;
  user: AuthUser;
}

export const PinCodeSchema = z
  .string()
  .regex(/^\d{4}$/, "PIN must be exactly 4 digits");

export const PinSetupSchema = z.object({
  pin: PinCodeSchema,
  timeoutMinutes: z.number().int().min(-1).max(1440).optional(),
});

export const PinVerifySchema = z.object({
  pin: PinCodeSchema,
});

export const PinSettingsSchema = z.object({
  timeoutMinutes: z.number().int().min(-1).max(1440),
});

export const WalletChainIdSchema = z.enum([
  "stellar",
  "ethereum",
  "base",
  "polygon",
  "solana",
  "ton",
  "sui",
]);
export type WalletChainId = z.infer<typeof WalletChainIdSchema>;

export interface ChainWalletAccount {
  chainId: WalletChainId;
  name: string;
  network: string;
  family: "STELLAR" | "EVM" | "SVM" | "TON" | "MOVE";
  symbol: string;
  address: string;
  balanceNative: number;
  usdRate: number;
  balanceUsd: number;
  faucetUrl: string;
  explorerUrl: string;
  isPrimary: boolean;
}

export interface MultiWalletPortfolio {
  hasWallet: boolean;
  primaryStellarAddress: string;
  primaryEvmAddress: string;
  totalUsd: number;
  totalNgn: number | null;
  chains: ChainWalletAccount[];
}

export const ChainSendSchema = z.object({
  destination: z.string().trim().min(8, "Enter a valid destination address").max(128),
  amountUsd: z.number().positive("Amount must be greater than 0").max(100_000),
  memo: z.string().trim().max(120).optional(),
});

export const SignUpSchema = z.object({
  username: z.string().trim().regex(/^[A-Za-z0-9_]{3,24}$/, "Use 3–24 letters, numbers or underscores.").optional(),
  name: z.string().trim().min(2, "Enter your name").max(80),
  email: z.string().trim().toLowerCase().email("Enter a valid email address"),
  password: z.string().min(6, "Password must be at least 6 characters").max(128),
});

export const LoginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address"),
  password: z.string().min(1, "Enter your password").max(128),
});
