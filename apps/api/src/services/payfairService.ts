import { payoutDestinations, payoutStroops } from "../providers/stellar.js";
import { personalReply } from "./bobInsights.js";
import { allocate, autopilot, emergency, readPriorities, subscriptionDNA } from "./bobMoneyTools.js";
import type { BobWalletDraft } from "@payfair/shared";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import {
  MAX_SUB_CARDS,
  ngnToXlm,
  stellarExplorerTxUrl,
  type ActivitySignal,
  type AgentProposal,
  type AgentTask,
  type CardCategory,
  type CardStatus,
  type DashboardSnapshot,
  type SimulatedAsset,
  type LedgerTransaction,
  type TaskRecipient,
  type TaskSchedule,
  type TaskType,
  type TurboPolicy,
  type VaultAccount,
  type VirtualSubCard,
} from "@payfair/shared";
import { PayFairDatabase, type VaultRow } from "../db/database.js";
import { AIAgentProvider, suggestCheaperAlternative } from "../providers/aiAgent.js";
import type { CardIssuerProvider } from "../providers/cardIssuer.js";
import { StellarTestnetProvider } from "../providers/stellar.js";
import type { StorageProvider } from "../providers/storage.js";
import { AutomationService } from "./automationService.js";
import { WeeklyReportService } from "./weeklyReportService.js";
import {
  decryptWalletSecret,
  encryptWalletSecret,
  vaultSecretAad,
} from "./secretVault.js";

function paymentSummary(recipients:TaskRecipient[]) {
  return recipients.map(r => {
    const id = r.stellarAddress || r.identifier;
    return r.name + " · " + (id.length > 4 ? "•••• " + id.slice(-4) : "••••") + " · ₦" + r.amountNgn.toLocaleString("en-NG");
  });
}

export interface PayFairServiceDeps {
  db: PayFairDatabase;
  cardIssuer: CardIssuerProvider;
  stellar: StellarTestnetProvider;
  ai: AIAgentProvider;
  storage: StorageProvider;
}

export class PayFairService {
  private readonly db: PayFairDatabase;
  private readonly cardIssuer: CardIssuerProvider;
  private readonly stellar: StellarTestnetProvider;
  private readonly ai: AIAgentProvider;
  private readonly storage: StorageProvider;

  constructor(deps: PayFairServiceDeps) {
    this.db = deps.db;
    this.cardIssuer = deps.cardIssuer;
    this.stellar = deps.stellar;
    this.ai = deps.ai;
    this.storage = deps.storage;
  }

  public getDatabase(): PayFairDatabase {
    return this.db;
  }

  public async getOrCreateDefaultDemoVault(): Promise<DashboardSnapshot> {
    const existing = await this.db.db
      .prepare("SELECT * FROM vaults ORDER BY created_at DESC LIMIT 1")
      .get() as unknown as VaultRow | undefined;

    if (existing) {
      return await this.getDashboardSnapshot(existing.id);
    }

    return await this.createDemoVault("Adaeze Okonkwo");
  }

  public async createDemoVault(
    displayName = "Adaeze Okonkwo",
    externalFreighterPublicKey?: string
  ): Promise<DashboardSnapshot> {
    const provisioned = await this.stellar.provisionDemoVault();
    const vaultId = this.db.generateId("vault");
    const now = new Date().toISOString();

    const walletMode = externalFreighterPublicKey ? "FREIGHTER" : "DEMO_FRIENDBOT";
    const mainPub = externalFreighterPublicKey || provisioned.mainPublicKey;
    const mainSec = externalFreighterPublicKey
      ? null
      : encryptWalletSecret(provisioned.mainSecretKey, vaultSecretAad(vaultId, "stellar"));
    const yieldSec = encryptWalletSecret(provisioned.yieldSecretKey, vaultSecretAad(vaultId, "yield"));

    await this.db.db
      .prepare(
        `INSERT INTO vaults (
          id, display_name, wallet_mode, stellar_public_key, stellar_secret_key,
          yield_vault_public_key, yield_vault_secret_key, main_balance_ngn,
          yield_balance_ngn, yield_apy, total_saved_ngn, autonomy_mode,
          turbo_policy_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        vaultId,
        displayName,
        walletMode,
        mainPub,
        mainSec,
        provisioned.yieldPublicKey,
        yieldSec,
        420_000,
        68_500,
        14.5,
        24_500,
        "ASK_FIRST",
        null,
        now
      );

    await this.recordLedger({
      vaultId,
      kind: "VAULT_FUND",
      title: provisioned.fundedOnTestnet
        ? "Stellar Testnet Vault funded via Friendbot (10,000 XLM)"
        : "PayEven Demo Vault initialized (Testnet sandbox mode)",
      amountNgn: 420_000,
      tag: "Main Vault",
      status: provisioned.fundedOnTestnet ? "SETTLED" : "SIMULATED",
      stellarTxHash: null,
      metadata: {
        stellarPublicKey: mainPub,
        yieldVaultPublicKey: provisioned.yieldPublicKey,
        fundedOnTestnet: provisioned.fundedOnTestnet,
      },
    });

    // Seed 5 realistic sub-cards (leaving 5 open slots up to the 10-card cap)
    const starterCards: Array<{
      label: string;
      category: CardCategory;
      linkedService: string;
      tag: string;
      accentTone: VirtualSubCard["accentTone"];
      monthlyBudgetNgn: number;
      allocatedBalanceNgn: number;
      spentThisMonthNgn: number;
      daysInactive: number;
      sessionsLast30d: number;
      inactivityThresholdDays: number;
      nextBillingDate: string;
      isFreeTrial?: boolean;
      trialDaysTotal?: number | null;
      trialDaysRemaining?: number | null;
    }> = [
      {
        label: "Adobe Creative Cloud",
        category: "SUBSCRIPTION",
        linkedService: "Adobe CC",
        tag: "Free Trial",
        accentTone: "rose",
        monthlyBudgetNgn: 28_500,
        allocatedBalanceNgn: 28_500,
        spentThisMonthNgn: 0,
        daysInactive: 6,
        sessionsLast30d: 1,
        inactivityThresholdDays: 7,
        nextBillingDate: "2026-12-08",
        isFreeTrial: true,
        trialDaysTotal: 7,
        trialDaysRemaining: 1,
      },
      {
        label: "Spotify Family",
        category: "SUBSCRIPTION",
        linkedService: "Spotify",
        tag: "Subscriptions",
        accentTone: "amber",
        monthlyBudgetNgn: 2_500,
        allocatedBalanceNgn: 15_000,
        spentThisMonthNgn: 0,
        daysInactive: 24,
        sessionsLast30d: 0,
        inactivityThresholdDays: 14,
        nextBillingDate: "2026-12-09",
      },
      {
        label: "Instagram Boost",
        category: "SUBSCRIPTION",
        linkedService: "Instagram",
        tag: "Social Media",
        accentTone: "rose",
        monthlyBudgetNgn: 18_000,
        allocatedBalanceNgn: 36_000,
        spentThisMonthNgn: 0,
        daysInactive: 19,
        sessionsLast30d: 1,
        inactivityThresholdDays: 14,
        nextBillingDate: "2026-12-10",
      },
      {
        label: "Airtel 5G Home WiFi",
        category: "BILL",
        linkedService: "Airtel DU",
        tag: "Bills",
        accentTone: "emerald",
        monthlyBudgetNgn: 25_000,
        allocatedBalanceNgn: 50_000,
        spentThisMonthNgn: 0,
        daysInactive: 0,
        sessionsLast30d: 30,
        inactivityThresholdDays: 30,
        nextBillingDate: "2027-01-01",
      },
      {
        label: "Team Payroll Vault",
        category: "PAYROLL",
        linkedService: "Monthly Salary",
        tag: "Monthly Salary",
        accentTone: "zinc",
        monthlyBudgetNgn: 180_000,
        allocatedBalanceNgn: 180_000,
        spentThisMonthNgn: 0,
        daysInactive: 3,
        sessionsLast30d: 12,
        inactivityThresholdDays: 30,
        nextBillingDate: "2026-12-28",
      },
    ];

    const createdCardIds: Record<string, string> = {};
    for (const [index, sc] of starterCards.entries()) {
      const slotIndex = index + 1;
      const issued = this.cardIssuer.issueVirtualSubCard(sc.label, slotIndex);
      const cardId = this.db.generateId("card");
      createdCardIds[sc.tag] = cardId;

      const status: CardStatus =
        (sc.isFreeTrial && (sc.trialDaysRemaining ?? 9) <= 2) ||
        (sc.category === "SUBSCRIPTION" &&
          sc.daysInactive >= sc.inactivityThresholdDays)
          ? "AT_RISK"
          : "ACTIVE";

      const activity: ActivitySignal = {
        serviceName: sc.linkedService,
        daysInactive: sc.daysInactive,
        sessionsLast30d: sc.sessionsLast30d,
        lastActiveAt: new Date(
          Date.now() - sc.daysInactive * 86_400_000
        ).toISOString(),
        connected: true,
        source: "CONNECTED_MONITOR",
      };

      await this.db.db
        .prepare(
          `INSERT INTO sub_cards (
            id, vault_id, slot_index, label, category, linked_service, tag,
            masked_pan, full_pseudo_pan, last4, expiry, cvv, accent_tone,
            monthly_budget_ngn, allocated_balance_ngn, spent_this_month_ngn,
            status, inactivity_threshold_days, next_billing_date,
            auto_sweep_enabled, is_free_trial, trial_days_total,
            trial_days_remaining, cancellation_memo, activity_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          cardId,
          vaultId,
          slotIndex,
          sc.label,
          sc.category,
          sc.linkedService,
          sc.tag,
          issued.maskedPan,
          issued.fullPseudoPan,
          issued.last4,
          issued.expiry,
          issued.cvv,
          sc.accentTone,
          sc.monthlyBudgetNgn,
          sc.allocatedBalanceNgn,
          sc.spentThisMonthNgn,
          status,
          sc.inactivityThresholdDays,
          sc.nextBillingDate,
          1,
          sc.isFreeTrial ? 1 : 0,
          sc.trialDaysTotal ?? null,
          sc.trialDaysRemaining ?? null,
          null,
          JSON.stringify(activity),
          now
        );
    }

    // Seed 3 tagged tasks matching the user's exact scenarios: Airtel WiFi, Monthly Salary, JAMB Batch
    const starterTasks: Array<{
      title: string;
      tag: string;
      taskType: TaskType;
      linkedCardId: string | null;
      schedule: TaskSchedule;
      recipients: TaskRecipient[];
    }> = [
      {
        title: "Pay Airtel 5G Home WiFi",
        tag: "Bills",
        taskType: "RECURRING_BILL",
        linkedCardId: createdCardIds["Bills"] || null,
        schedule: "MONTHLY_1ST",
        recipients: [
          {
            name: "Airtel Nigeria (DU Router #0802-441-9902)",
            identifier: "08024419902",
            amountNgn: 25_000,
            note: "Monthly Unlimited 5G Plan",
          },
        ],
      },
      {
        title: "December Team Salary Dispatch",
        tag: "Monthly Salary",
        taskType: "PEOPLE_PAYOUT",
        linkedCardId: createdCardIds["Monthly Salary"] || null,
        schedule: "MONTHLY_28TH",
        recipients: [
          {
            name: "Chinedu Eze (Frontend)",
            identifier: "0128493021 · GTBank",
            amountNgn: 65_000,
            note: "Salary for December",
          },
          {
            name: "Zainab Musa (Design)",
            identifier: "8094412033 · Moniepoint",
            amountNgn: 60_000,
            note: "Salary for December",
          },
          {
            name: "Tunde Balogun (Ops)",
            identifier: "2049182210 · Kuda",
            amountNgn: 55_000,
            note: "Salary for December",
          },
        ],
      },
      {
        title: "JAMB 2026 UTME Student Batch",
        tag: "JAMB Batch",
        taskType: "BATCH_REGISTRATION",
        linkedCardId: null,
        schedule: "ONE_TIME",
        recipients: [
          {
            name: "Emeka Okafor",
            identifier: "08035512901",
            amountNgn: 7_700,
            note: "JAMB UTME e-PIN + CBT Registration",
          },
          {
            name: "Aisha Abdullahi",
            identifier: "08147729014",
            amountNgn: 7_700,
            note: "JAMB UTME e-PIN + CBT Registration",
          },
          {
            name: "Femi Adeyemi",
            identifier: "07068810422",
            amountNgn: 7_700,
            note: "JAMB UTME e-PIN + CBT Registration",
          },
          {
            name: "Ngozi Nwosu",
            identifier: "09023318845",
            amountNgn: 7_700,
            note: "JAMB UTME e-PIN + CBT Registration",
          },
        ],
      },
    ];

    for (const task of starterTasks) {
      const total = task.recipients.reduce((sum, r) => sum + r.amountNgn, 0);
      await this.db.db
        .prepare(
          `INSERT INTO agent_tasks (
            id, vault_id, title, tag, task_type, linked_card_id, schedule,
            recipients_json, total_amount_ngn, status, last_run_at, last_tx_hash, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          this.db.generateId("task"),
          vaultId,
          task.title,
          task.tag,
          task.taskType,
          task.linkedCardId,
          task.schedule,
          JSON.stringify(task.recipients),
          total,
          "ACTIVE",
          null,
          null,
          now
        );
    }

    // Run initial AI scan so the Approval Queue immediately displays live waste alerts
    await this.runAgentScan(vaultId);
    return await this.getDashboardSnapshot(vaultId);
  }

  /**
   * Creates a clean, empty, strictly isolated vault for real user signups:
   * ₦0 balance, 0 pre-created cards, 0 bills, 0 proposals, and NO auto-provisioned wallet.
   */
  public async createEmptyVault(displayName: string): Promise<DashboardSnapshot> {
    const vaultId = this.db.generateId("vault");
    const now = new Date().toISOString();

    await this.db.db
      .prepare(
        `INSERT INTO vaults (
          id, display_name, wallet_mode, stellar_public_key, stellar_secret_key,
          yield_vault_public_key, yield_vault_secret_key, main_balance_ngn,
          yield_balance_ngn, yield_apy, total_saved_ngn, autonomy_mode,
          turbo_policy_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        vaultId,
        displayName,
        "DEMO_FRIENDBOT",
        "",
        null,
        "",
        null,
        0,
        0,
        14.5,
        0,
        "ASK_FIRST",
        null,
        now
      );

    return await this.getDashboardSnapshot(vaultId);
  }

  // A wallet preview needs only the balance and scheduled amounts, never recipients.
  public async billPlan(vaultId: string) {
    return this.db.db.transaction(async () => {
      const { main_balance_ngn, bob_autopilot_json } = await this.getVaultRowOrThrow(vaultId);
      const rows = await this.db.db.prepare(
        "SELECT title, status, schedule, total_amount_ngn FROM agent_tasks WHERE vault_id = ? AND status = 'ACTIVE' AND schedule != 'MANUAL'"
      ).all(vaultId);
      return {
        balance: Number(main_balance_ngn),
        buffer: readPriorities(bob_autopilot_json)?.buffer,
        tasks: rows.map(row => ({
          title: String(row.title), status: "ACTIVE" as const,
          schedule: row.schedule as AgentTask["schedule"],
          totalAmountNgn: Number(row.total_amount_ngn),
        })),
      };
    });
  }

  public async getDashboardSnapshot(vaultId: string): Promise<DashboardSnapshot> {
    const { vaultRow, cards, tasks, proposals, transactions, simulatedHistory } = await this.db.db.transaction(async () => ({
      vaultRow: await this.getVaultRowOrThrow(vaultId),
      cards: await this.listCards(vaultId),
      tasks: await this.listTasks(vaultId),
      proposals: await this.listProposals(vaultId),
      transactions: await this.listTransactions(vaultId),
      simulatedHistory: await this.listTransactions(vaultId, true),
    }));

    const turboPolicy: TurboPolicy | null = vaultRow.turbo_policy_json
      ? (JSON.parse(vaultRow.turbo_policy_json) as TurboPolicy)
      : null;

    const vault: VaultAccount = {
      id: vaultRow.id,
      displayName: vaultRow.display_name,
      walletMode: vaultRow.wallet_mode as VaultAccount["walletMode"],
      stellarPublicKey: vaultRow.stellar_public_key,
      yieldVaultPublicKey: vaultRow.yield_vault_public_key,
      mainBalanceNgn: vaultRow.main_balance_ngn,
      mainBalanceXlm: ngnToXlm(vaultRow.main_balance_ngn),
      yieldBalanceNgn: vaultRow.yield_balance_ngn,
      yieldBalanceXlm: ngnToXlm(vaultRow.yield_balance_ngn),
      yieldApy: vaultRow.yield_apy,
      estimatedAnnualYieldNgn: Math.round(
        (vaultRow.yield_balance_ngn * vaultRow.yield_apy) / 100
      ),
      totalSavedNgn: vaultRow.total_saved_ngn,
      autonomyMode: vaultRow.autonomy_mode as VaultAccount["autonomyMode"],
      turboPolicy,
      createdAt: vaultRow.created_at,
    };

    return {
      vault,
      cards,
      tasks,
      proposals,
      transactions,
      autopilotBufferKobo: readPriorities(vaultRow.bob_autopilot_json)?.buffer,
      autopilot: await new AutomationService(this.db, this.storage).getAutopilotState(vaultId),
      weeklyReport: await new WeeklyReportService(this.db).getSettings(vaultId),
      simulatedHistory: simulatedHistory.slice(0, 100),
      simulatedAssets: this.holdings(simulatedHistory),
      systemMeta: {
        stellarNetwork: "TESTNET",
        cardIssuerProvider: this.cardIssuer.name,
        storageProvider: this.storage.name,
        aiProvider: this.ai.name,
        maxSubCards: MAX_SUB_CARDS,
        sorobanContractPath: "contracts/payfair-vault/src/lib.rs",
      },
    };
  }

  public async createTestnetWallet(vaultId: string): Promise<DashboardSnapshot> {
    const vault = await this.getVaultRowOrThrow(vaultId);
    if (!vault.stellar_public_key) {
      const main = Keypair.random();
      const yieldWallet = Keypair.random();
      const encryptedMain = encryptWalletSecret(main.secret(), vaultSecretAad(vaultId, "stellar"));
      const encryptedYield = encryptWalletSecret(yieldWallet.secret(), vaultSecretAad(vaultId, "yield"));
      await this.db.db.prepare(`UPDATE vaults SET wallet_mode = 'DEMO_FRIENDBOT',
        stellar_public_key = ?, stellar_secret_key = ?, yield_vault_public_key = ?,
        yield_vault_secret_key = ? WHERE id = ? AND stellar_public_key = ''`)
        .run(main.publicKey(), encryptedMain, yieldWallet.publicKey(), encryptedYield, vaultId);
    }
    return await this.getDashboardSnapshot(vaultId);
  }

  public async getTestnetWalletRecovery(vaultId: string) {
    const vault = await this.getVaultRowOrThrow(vaultId);
    const decryptedSecret = decryptWalletSecret(
      vault.stellar_secret_key,
      vaultSecretAad(vaultId, "stellar")
    );
    if (vault.wallet_mode !== "DEMO_FRIENDBOT" || !decryptedSecret ||
        !StrKey.isValidEd25519SecretSeed(decryptedSecret) ||
        Keypair.fromSecret(decryptedSecret).publicKey() !== vault.stellar_public_key) {
      throw new Error("Recovery keys for linked wallets are managed by their wallet provider.");
    }
    return { publicKey: vault.stellar_public_key, secretKey: decryptedSecret, network: "TESTNET" as const };
  }

  public async verifyReceiptOwnership(
    vaultId: string,
    safeFilename: string,
    receiptPayload: Record<string, unknown> | null
  ): Promise<boolean> {
    if (receiptPayload && typeof receiptPayload.vaultId === "string") {
      return receiptPayload.vaultId === vaultId;
    }
    const receiptPath = `/api/media/receipts/${safeFilename}`;
    const execMatch = await this.db.db
      .prepare("SELECT 1 FROM autopilot_executions WHERE vault_id = ? AND receipt_url = ? LIMIT 1")
      .get(vaultId, receiptPath);
    if (execMatch) return true;
    const ledgerMatch = await this.db.db
      .prepare("SELECT 1 FROM ledger_transactions WHERE vault_id = ? AND metadata_json LIKE ? LIMIT 1")
      .get(vaultId, `%${receiptPath}%`);
    return Boolean(ledgerMatch);
  }

  public async getTestnetWalletSnapshot(vaultId: string) {
    const {stellar_public_key: address} = await this.getVaultRowOrThrow(vaultId);
    return StrKey.isValidEd25519PublicKey(address) ? this.stellar.getTestnetAccountSnapshot(address) : null;
  }

  public async getTestnetWalletBalance(vaultId: string): Promise<string | null> {
    const { stellar_public_key: address } = await this.getVaultRowOrThrow(vaultId);
    return StrKey.isValidEd25519PublicKey(address) ? this.stellar.getTestnetXlmBalance(address) : null;
  }

  public async sendTestnetXlm(vaultId: string, destination: string, amount: string, memo?: string) {
    if (!StrKey.isValidEd25519PublicKey(destination)) {
      throw new Error("Enter a valid Stellar Testnet address.");
    }
    if (memo && Buffer.byteLength(memo, "utf8") > 28) {
      throw new Error("Stellar memos must be 28 bytes or fewer.");
    }
    const { secretKey } = await this.getTestnetWalletRecovery(vaultId);
    const balance = await this.getTestnetWalletBalance(vaultId);
    if (balance === null || Number(balance) < Number(amount)) {
      throw new Error("Insufficient on-chain XLM. Fund your wallet before sending.");
    }
    return this.stellar.sendTestnetXlm(secretKey, destination, amount, memo);
  }

  public async requestTestnetFunds(vaultId: string): Promise<{ status: "funded" | "already-funded" | "pending"; balance: string | null }> {
    const vault = await this.getVaultRowOrThrow(vaultId);
    if (!StrKey.isValidEd25519PublicKey(vault.stellar_public_key)) {
      throw new Error("Create or link a Stellar Testnet wallet first.");
    }
    const current = await this.getTestnetWalletBalance(vaultId);
    if (current !== null) return { status: "already-funded", balance: current };
    if (!await this.stellar.fundWithFriendbot(vault.stellar_public_key)) {
      const balance = await this.getTestnetWalletBalance(vaultId);
      if (balance !== null) return { status: "already-funded", balance };
      throw new Error("Friendbot could not fund this address. Try again in a minute.");
    }
    if (vault.yield_vault_public_key) {
      void this.stellar.fundWithFriendbot(vault.yield_vault_public_key);
    }
    const balance = await this.getTestnetWalletBalance(vaultId).catch(() => null);
    return { status: balance === null ? "pending" : "funded", balance };
  }

  public async connectFreighterWallet(
    vaultId: string,
    publicKey: string
  ): Promise<DashboardSnapshot> {
    const vault = await this.getVaultRowOrThrow(vaultId);
    if (!StrKey.isValidEd25519PublicKey(publicKey)) throw new Error("Invalid Stellar address.");
    if (vault.stellar_public_key && vault.stellar_public_key !== publicKey) {
      throw new Error("This vault already has a wallet. Replacing it could detach its funds.");
    }
    if (vault.stellar_secret_key) return await this.getDashboardSnapshot(vaultId);
    await this.db.db
      .prepare(
        "UPDATE vaults SET wallet_mode = 'FREIGHTER', stellar_public_key = ? WHERE id = ?"
      )
      .run(publicKey, vaultId);
    return await this.getDashboardSnapshot(vaultId);
  }

  public async bobMoneyTools(vaultId: string, question: string) {
    const insights = await personalReply(this.db.db, vaultId, question);
    if (insights) return insights;
    if (/\b(?:subscription dna|check my subscriptions for (?:overlap|duplicates)|which subscriptions overlap|overlapping subscriptions?|duplicate subscriptions?|subscriptions? (?:overlap|are duplicated)|paying (?:twice|for the same))\b/i.test(question)) {
      return subscriptionDNA(await this.listCards(vaultId));
    }
    if (/^(?:i (?:lost my job|lost my income|got laid off)|my (?:salary|pay|income) (?:was cut|dropped))[.!]?$/i.test(question)) question = "Emergency mode";
    const crisis = /\b(?:emergency mode|emergency budget|survival budget)\b/i.test(question);
    if (!crisis && !/\bautopilot\b/i.test(question)) return null;
    return this.db.db.transaction(async () => {
      await this.db.db.lockRow("vaults", vaultId);
      const row = await this.getVaultRowOrThrow(vaultId);
      const tasks = await this.listTasks(vaultId);
      const saved = readPriorities(row.bob_autopilot_json);
      if (crisis) return emergency(question, tasks, row.main_balance_ngn, saved);
      const {answer, save} = autopilot(question, tasks, row.main_balance_ngn, saved);
      if (save !== undefined) {
        if (row.bob_autopilot_json === undefined) {
          return { text: "Autopilot settings are unavailable. Nothing was changed.", actions: [] };
        }
        await this.db.db.prepare("UPDATE vaults SET bob_autopilot_json = ? WHERE id = ?")
          .run(save ? JSON.stringify(save) : null, vaultId);
      }
      return answer;
    });
  }

  public async fundMainVault(
    vaultId: string,
    amountNgn: number
  ): Promise<DashboardSnapshot> {
    await this.db.db.transaction(async () => {
      await this.db.db.lockRow("vaults", vaultId);
      const vaultRow = await this.getVaultRowOrThrow(vaultId);
      const plan = readPriorities(vaultRow.bob_autopilot_json);
      const split = plan ? allocate(await this.listTasks(vaultId),
        Math.round((vaultRow.main_balance_ngn + amountNgn) * 100), plan) : undefined;
      await this.db.db
        .prepare(
          "UPDATE vaults SET main_balance_ngn = main_balance_ngn + ? WHERE id = ?"
        )
        .run(amountNgn, vaultId);

      await this.recordLedger({
        vaultId,
        kind: "VAULT_FUND",
        title: `Topped up Main Vault (+${amountNgn.toLocaleString("en-NG")} NGN)`,
        amountNgn,
        tag: "Main Vault",
        status: "SETTLED",
        stellarTxHash: null,
        metadata: { stellarPublicKey: vaultRow.stellar_public_key, autopilotKobo: split },
      });
    });

    return await this.getDashboardSnapshot(vaultId);
  }

  async recentBobPrompts(vaultId: string, threadId: string): Promise<string[]> {
    const row = await this.db.db.prepare(
      "SELECT messages_json FROM bob_threads WHERE vault_id = ? AND thread_id = ?"
    ).get(vaultId, threadId);
    if (!row) return [];
    const messages: {role:string; text:string}[] = JSON.parse(String(row.messages_json));
    return messages.filter(m => m.role === "user").slice(-6).reverse().map(m => m.text);
  }

  async chatHistory(vaultId: string) {
    const rows = await this.db.db.prepare(
      "SELECT thread_id, messages_json, updated_at FROM bob_threads WHERE vault_id = ? ORDER BY updated_at DESC LIMIT 30"
    ).all(vaultId);
    return rows.map(row => ({id: row.thread_id, updatedAt: row.updated_at, messages: JSON.parse(String(row.messages_json))}));
  }

  async saveThread(vaultId: string, id: string, messages: unknown[]) {
    await this.db.db.prepare(`INSERT INTO bob_threads (vault_id,thread_id,messages_json,revision,updated_at)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT(vault_id,thread_id) DO UPDATE SET
      messages_json = excluded.messages_json, revision = excluded.revision, updated_at = excluded.updated_at
      WHERE excluded.revision >= bob_threads.revision`).run(vaultId, id, JSON.stringify(messages), messages.length, new Date().toISOString());
  }

  async clearChatHistory(vaultId: string) {
    await this.db.db.prepare("DELETE FROM bob_threads WHERE vault_id = ?").run(vaultId);
  }

  private holdings(rows: LedgerTransaction[]): SimulatedAsset[] {
    const assets = new Map<string, SimulatedAsset>();
    const add = (symbol: string, name: string, contract: string, units: number) => {
      const key = symbol + ":" + contract;
      const item = assets.get(key) ?? {symbol, name, contract, units: 0};
      item.units += units;
      if (name !== symbol) item.name = name;
      assets.set(key, item);
    };
    for (const row of rows.slice().reverse()) {
      const d = row.metadata as BobWalletDraft | undefined;
      if (d?.kind !== "buy" || !Number.isFinite(d.units) || d.units <= 0) continue;
      add(d.symbol.toUpperCase(), d.coin, d.contract || "", d.units);
      if (d.funding) add(d.funding.symbol, d.funding.symbol, "", -d.funding.units);
    }
    return [...assets.values()].filter(a => a.units > 1e-14);
  }

  public async recordBobWalletSimulation(
    vaultId: string, approvalId: string, draft: BobWalletDraft, amountNgn: number
  ): Promise<boolean> {
    return this.db.db.transaction(async () => {
      await this.db.db.lockRow("vaults", vaultId);
      const id = "bob_" + approvalId;
      const existing = await this.db.db.prepare("SELECT id FROM ledger_transactions WHERE id = ? AND vault_id = ?").get(id, vaultId);
      if (existing) return true;
      const balance = await this.getVaultRowOrThrow(vaultId);
      if (draft.kind === "buy" && draft.funding) {
        const {symbol, units} = draft.funding;
        const source = this.holdings(await this.listTransactions(vaultId, true))
          .find(a => !a.contract && a.symbol === symbol);
        if (!source || !Number.isFinite(units) || units <= 0 || source.units < units || amountNgn !== 0) return false;
      } else {
        if (!(amountNgn > 0) || Number(balance.main_balance_ngn) < amountNgn) return false;
        await this.db.db.prepare("UPDATE vaults SET main_balance_ngn = main_balance_ngn - ? WHERE id = ?").run(amountNgn, vaultId);
      }
      await this.recordLedger({
        id, vaultId, amountNgn, kind: "BOB_WALLET_SIMULATION", tag: "Bob", status: "SIMULATED",
        title: draft.kind === "buy" ? "Bought " + draft.symbol : "Sent to " + draft.recipients.length + " wallet(s)",
        stellarTxHash: null, metadata: { ...draft },
      });
      return true;
    });
  }

  public async createSubCard(
    vaultId: string,
    input: {
      label: string;
      category: CardCategory;
      linkedService: string;
      allowedMerchants?: string[];
      tag: string;
      monthlyBudgetNgn: number;
      initialAllocationNgn: number;
      inactivityThresholdDays: number;
      autoSweepEnabled: boolean;
      isFreeTrial?: boolean;
      trialDaysTotal?: number | null;
      trialDaysRemaining?: number | null;
    }
  ): Promise<DashboardSnapshot> {
    await this.db.db.transaction(async () => {
      await this.db.db.lockRow("vaults", vaultId);
      const vaultRow = await this.getVaultRowOrThrow(vaultId);
      const existingCards = await this.listCards(vaultId);

      if (existingCards.length >= MAX_SUB_CARDS) {
        throw new Error(
          `Sub-card limit reached: maximum ${MAX_SUB_CARDS} virtual sub-cards per PayEven account.`
        );
      }
      if (input.initialAllocationNgn > vaultRow.main_balance_ngn) {
        throw new Error("Insufficient Main Vault balance for initial card allocation.");
      }

      const usedSlots = new Set(existingCards.map((c) => c.slotIndex));
      let slotIndex = 1;
      while (usedSlots.has(slotIndex) && slotIndex <= MAX_SUB_CARDS) slotIndex++;

      const issued = this.cardIssuer.issueVirtualSubCard(input.label, slotIndex);
      const cardId = this.db.generateId("card");
      const now = new Date().toISOString();
      const nextBilling = new Date(Date.now() + 28 * 86_400_000)
        .toISOString()
        .slice(0, 10);

      const tones: Array<VirtualSubCard["accentTone"]> = [
        "emerald",
        "slate",
        "zinc",
        "amber",
        "rose",
      ];
      const accentTone = tones[(slotIndex - 1) % tones.length];

      const activity: ActivitySignal = {
        serviceName: input.linkedService,
        daysInactive: 0,
        sessionsLast30d: 8,
        lastActiveAt: now,
        connected: true,
        source: "CONNECTED_MONITOR",
      };

      if (input.initialAllocationNgn > 0) {
        await this.db.db
          .prepare(
            "UPDATE vaults SET main_balance_ngn = main_balance_ngn - ? WHERE id = ?"
          )
          .run(input.initialAllocationNgn, vaultId);
      }

      const isFreeTrial = Boolean(input.isFreeTrial);
      const trialDaysTotal = isFreeTrial ? (input.trialDaysTotal ?? 7) : null;
      const trialDaysRemaining = isFreeTrial
        ? (input.trialDaysRemaining ?? Math.min(2, trialDaysTotal ?? 3))
        : null;
      const initialStatus: CardStatus =
        isFreeTrial && (trialDaysRemaining ?? 9) <= 2 ? "AT_RISK" : "ACTIVE";

      const normalizedMerchants = Array.from(
        new Set(
          [
            input.linkedService.trim(),
            ...(input.allowedMerchants ?? []).map((m) => m.trim()),
          ].filter(Boolean)
        )
      );

      await this.db.db
        .prepare(
          `INSERT INTO sub_cards (
            id, vault_id, slot_index, label, category, linked_service, tag,
            masked_pan, full_pseudo_pan, last4, expiry, cvv, accent_tone,
            monthly_budget_ngn, allocated_balance_ngn, spent_this_month_ngn,
            status, inactivity_threshold_days, next_billing_date,
            auto_sweep_enabled, is_free_trial, trial_days_total,
            trial_days_remaining, cancellation_memo, allowed_merchants_json, activity_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          cardId,
          vaultId,
          slotIndex,
          input.label,
          input.category,
          input.linkedService,
          input.tag,
          issued.maskedPan,
          issued.fullPseudoPan,
          issued.last4,
          issued.expiry,
          issued.cvv,
          accentTone,
          input.monthlyBudgetNgn,
          input.initialAllocationNgn,
          0,
          initialStatus,
          input.inactivityThresholdDays,
          nextBilling,
          input.autoSweepEnabled ? 1 : 0,
          isFreeTrial ? 1 : 0,
          trialDaysTotal,
          trialDaysRemaining,
          null,
          JSON.stringify(normalizedMerchants),
          JSON.stringify(activity),
          now
        );

      await this.recordLedger({
        vaultId,
        kind: "CARD_ALLOCATE",
        title: `Issued Prepaid Card #${slotIndex}: ${input.label} (•••• ${issued.last4})`,
        amountNgn: input.initialAllocationNgn,
        tag: input.tag,
        status: "SETTLED",
        stellarTxHash: null,
        metadata: {
          cardId,
          slotIndex,
          provider: issued.provider,
          allowedMerchants: normalizedMerchants,
        },
      });
    });

    return await this.getDashboardSnapshot(vaultId);
  }

  public async updateCardMerchants(
    vaultId: string,
    cardId: string,
    allowedMerchants: string[]
  ): Promise<DashboardSnapshot> {
    const card = await this.getCardOrThrow(vaultId, cardId);
    const cleaned = Array.from(
      new Set(allowedMerchants.map((m) => m.trim()).filter(Boolean))
    );
    if (cleaned.length === 0) {
      throw new Error("Assign at least one approved merchant or service.");
    }
    await this.db.db
      .prepare(
        "UPDATE sub_cards SET allowed_merchants_json = ?, linked_service = ? WHERE id = ? AND vault_id = ?"
      )
      .run(JSON.stringify(cleaned), cleaned[0], cardId, vaultId);

    await this.recordLedger({
      vaultId,
      kind: "CARD_ALLOCATE",
      title: `Updated approved merchants on ${card.label} (${cleaned.join(", ")})`,
      amountNgn: 0,
      tag: card.tag,
      status: "SETTLED",
      stellarTxHash: null,
      metadata: { cardId, allowedMerchants: cleaned },
    });

    return await this.getDashboardSnapshot(vaultId);
  }

  public async updateCardActivity(
    vaultId: string,
    cardId: string,
    daysInactive: number,
    sessionsLast30d?: number
  ): Promise<DashboardSnapshot> {
    const card = await this.getCardOrThrow(vaultId, cardId);
    const updatedActivity: ActivitySignal = {
      ...card.activity,
      daysInactive,
      sessionsLast30d:
        sessionsLast30d ?? Math.max(0, Math.round(30 - daysInactive)),
      lastActiveAt: new Date(
        Date.now() - daysInactive * 86_400_000
      ).toISOString(),
    };

    let nextStatus: CardStatus = card.status;
    if (card.status !== "FROZEN") {
      nextStatus =
        card.category === "SUBSCRIPTION" &&
        daysInactive >= card.inactivityThresholdDays
          ? "AT_RISK"
          : "ACTIVE";
    }

    await this.db.db
      .prepare("UPDATE sub_cards SET activity_json = ?, status = ? WHERE id = ?")
      .run(JSON.stringify(updatedActivity), nextStatus, cardId);

    return await this.getDashboardSnapshot(vaultId);
  }

  public async freezeCardAndOptionalSweep(
    vaultId: string,
    cardId: string,
    sweepToYield: boolean,
    cancellationMemo?: string
  ): Promise<{ snapshot: DashboardSnapshot; stellarTxHash: string | null }> {
    const vaultRow = await this.getVaultRowOrThrow(vaultId);
    const card = await this.getCardOrThrow(vaultId, cardId);
    const memoText =
      cancellationMemo?.trim() ||
      (card.isFreeTrial
        ? `Canceled ${card.trialDaysTotal ?? 7}-day free trial before debit`
        : "Canceled inactive subscription plan");

    await this.db.db
      .prepare(
        "UPDATE sub_cards SET status = 'FROZEN', cancellation_memo = ? WHERE id = ?"
      )
      .run(memoText, cardId);

    let stellarTxHash: string | null = null;
    const receiptId = `PE-REC-${Date.now().toString(36).toUpperCase()}`;

    if (sweepToYield && card.allocatedBalanceNgn > 0) {
      const sweepAmount = card.allocatedBalanceNgn;
      const settlement = await this.stellar.submitYieldSweep({
        mainSecretKey: decryptWalletSecret(vaultRow.stellar_secret_key, vaultSecretAad(vaultId, "stellar")),
        yieldPublicKey: vaultRow.yield_vault_public_key,
        amountNgn: sweepAmount,
        cardLast4: card.last4,
      });

      stellarTxHash = settlement.txHash;

      await this.db.db
        .prepare("UPDATE sub_cards SET allocated_balance_ngn = 0 WHERE id = ?")
        .run(cardId);

      await this.db.db
        .prepare(
          `UPDATE vaults
           SET yield_balance_ngn = yield_balance_ngn + ?,
               total_saved_ngn = total_saved_ngn + ?
           WHERE id = ?`
        )
        .run(sweepAmount, card.monthlyBudgetNgn, vaultId);

      const receipt = await this.storage.putJsonReceipt(
        `${receiptId.toLowerCase()}.json`,
        {
          vaultId,
          receiptId,
          type: "SUBSCRIPTION_CANCEL_AND_YIELD_SWEEP",
          cardLabel: card.label,
          cardLast4: card.last4,
          linkedService: card.linkedService,
          cancellationMemo: memoText,
          cheaperAlternative: card.cheaperAlternative,
          sweptAmountNgn: sweepAmount,
          monthlySavedNgn: card.monthlyBudgetNgn,
          stellarTxHash: settlement.txHash,
          stellarExplorerUrl: settlement.explorerUrl,
          issuedAt: new Date().toISOString(),
        }
      );

      await this.recordLedger({
        vaultId,
        kind: "YIELD_SWEEP",
        title: `Canceled ${card.label} & swept idle funds to Yield`,
        amountNgn: sweepAmount,
        tag: card.tag,
        status: settlement.settledOnChain ? "SETTLED" : "SIMULATED",
        stellarTxHash: settlement.txHash,
        metadata: {
          receiptId,
          receiptUrl: receipt.url,
          cardId,
          cardLast4: card.last4,
          linkedService: card.linkedService,
          cancellationMemo: memoText,
          cheaperAlternative: card.cheaperAlternative,
          note: settlement.note,
        },
      });
    } else {
      await this.db.db
        .prepare(
          "UPDATE vaults SET total_saved_ngn = total_saved_ngn + ? WHERE id = ?"
        )
        .run(card.monthlyBudgetNgn, vaultId);

      await this.recordLedger({
        vaultId,
        kind: "YIELD_SWEEP",
        title: `Canceled ${card.label} (saved ₦${card.monthlyBudgetNgn.toLocaleString("en-NG")}/mo)`,
        amountNgn: card.monthlyBudgetNgn,
        tag: card.tag,
        status: "SETTLED",
        stellarTxHash: null,
        metadata: {
          receiptId,
          cardId,
          cardLast4: card.last4,
          linkedService: card.linkedService,
          cancellationMemo: memoText,
          cheaperAlternative: card.cheaperAlternative,
        },
      });
    }

    // Auto-resolve any pending freeze/sweep alerts targeting this card
    await this.db.db
      .prepare(
        `UPDATE agent_proposals
         SET status = 'APPROVED',
             stellar_tx_hash = COALESCE(stellar_tx_hash, ?),
             resolved_at = COALESCE(resolved_at, ?)
         WHERE vault_id = ? AND card_id = ? AND status = 'PENDING_APPROVAL'`
      )
      .run(stellarTxHash, new Date().toISOString(), vaultId, cardId);

    return {
      snapshot: await this.getDashboardSnapshot(vaultId),
      stellarTxHash,
    };
  }

  public async unfreezeCard(vaultId: string, cardId: string): Promise<DashboardSnapshot> {
    await this.getCardOrThrow(vaultId, cardId);
    await this.db.db
      .prepare("UPDATE sub_cards SET status = 'ACTIVE' WHERE id = ?")
      .run(cardId);
    return await this.getDashboardSnapshot(vaultId);
  }

  public async deleteSubCard(vaultId: string, cardId: string): Promise<DashboardSnapshot> {
    const card = await this.getCardOrThrow(vaultId, cardId);
    if (card.allocatedBalanceNgn > 0) {
      await this.db.db
        .prepare(
          "UPDATE vaults SET main_balance_ngn = main_balance_ngn + ? WHERE id = ?"
        )
        .run(card.allocatedBalanceNgn, vaultId);
    }
    await this.db.db.prepare("DELETE FROM sub_cards WHERE id = ?").run(cardId);
    return await this.getDashboardSnapshot(vaultId);
  }

  public async simulateCardCharge(
    vaultId: string,
    cardId: string,
    merchant: string,
    amountNgn: number
  ): Promise<{
    approved: boolean;
    reason: string;
    snapshot: DashboardSnapshot;
  }> {
    const card = await this.getCardOrThrow(vaultId, cardId);

    if (card.status === "FROZEN") {
      await this.db.db
        .prepare(
          "UPDATE vaults SET total_saved_ngn = total_saved_ngn + ? WHERE id = ?"
        )
        .run(amountNgn, vaultId);

      await this.recordLedger({
        vaultId,
        kind: "CARD_CHARGE_BLOCKED",
        title: `Blocked ${merchant} charge on frozen card ${card.label} (•••• ${card.last4})`,
        amountNgn,
        tag: card.tag,
        status: "BLOCKED",
        stellarTxHash: null,
        metadata: { cardId, merchant },
      });

      return {
        approved: false,
        reason: `Charge declined: ${card.label} (•••• ${card.last4}) is FROZEN by PayEven. Your Main Vault was untouched.`,
        snapshot: await this.getDashboardSnapshot(vaultId),
      };
    }

    if (amountNgn > card.allocatedBalanceNgn) {
      await this.recordLedger({
        vaultId,
        kind: "CARD_CHARGE_BLOCKED",
        title: `Blocked over-cap ${merchant} charge on ${card.label}`,
        amountNgn,
        tag: card.tag,
        status: "BLOCKED",
        stellarTxHash: null,
        metadata: { cardId, merchant, allocated: card.allocatedBalanceNgn },
      });

      return {
        approved: false,
        reason: `Charge declined: exceeds sub-card isolated balance (${card.allocatedBalanceNgn.toLocaleString("en-NG")} NGN). Main Vault protected.`,
        snapshot: await this.getDashboardSnapshot(vaultId),
      };
    }

    await this.db.db
      .prepare(
        `UPDATE sub_cards
         SET allocated_balance_ngn = allocated_balance_ngn - ?,
             spent_this_month_ngn = spent_this_month_ngn + ?
         WHERE id = ?`
      )
      .run(amountNgn, amountNgn, cardId);

    await this.recordLedger({
      vaultId,
      kind: "CARD_CHARGE",
      title: `Approved ${merchant} on ${card.label} (•••• ${card.last4})`,
      amountNgn,
      tag: card.tag,
      status: "SETTLED",
      stellarTxHash: null,
      metadata: { cardId, merchant },
    });

    return {
      approved: true,
      reason: `Approved on isolated sub-card ${card.label} (•••• ${card.last4}).`,
      snapshot: await this.getDashboardSnapshot(vaultId),
    };
  }

  public async runAgentScan(vaultId: string): Promise<{
    newProposalsCount: number;
    autoExecutedCount: number;
    snapshot: DashboardSnapshot;
  }> {
    const vaultRow = await this.getVaultRowOrThrow(vaultId);
    const cards = await this.listCards(vaultId);
    const existingPending = (await this.listProposals(vaultId)).filter(
      (p) => p.status === "PENDING_APPROVAL"
    );

    const recs = await this.ai.analyzeCardsForWasteAndIdleYield(
      cards,
      vaultRow.yield_apy
    );

    const turboPolicy: TurboPolicy | null = vaultRow.turbo_policy_json
      ? (JSON.parse(vaultRow.turbo_policy_json) as TurboPolicy)
      : null;

    const isTurboActive =
      vaultRow.autonomy_mode === "TURBO" &&
      turboPolicy !== null &&
      !turboPolicy.killSwitchActive;

    let newProposalsCount = 0;
    let autoExecutedCount = 0;

    for (const rec of recs) {
      const alreadyPending = existingPending.some(
        (p) => p.cardId === rec.cardId && p.actionType === rec.actionType
      );
      if (alreadyPending) continue;

      const proposalId = this.db.generateId("prop");
      const now = new Date().toISOString();

      const withinTurboCap =
        isTurboActive && rec.amountNgn <= (turboPolicy?.maxPerTxNgn ?? 0);

      if (withinTurboCap) {
        const result = await this.freezeCardAndOptionalSweep(
          vaultId,
          rec.cardId,
          rec.actionType === "FREEZE_AND_SWEEP" ||
            rec.actionType === "SWEEP_TO_YIELD",
          rec.isFreeTrialAlert
            ? "Auto-canceled by PayEven Turbo before free trial expired"
            : "Auto-canceled by PayEven Turbo due to inactivity"
        );
        await this.db.db
          .prepare(
            `INSERT INTO agent_proposals (
              id, vault_id, action_type, title, reasoning, card_id, task_id,
              amount_ngn, projected_annual_yield_ngn, status, stellar_tx_hash,
              created_at, resolved_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            proposalId,
            vaultId,
            rec.actionType,
            rec.title,
            rec.reasoning,
            rec.cardId,
            null,
            rec.amountNgn,
            rec.projectedAnnualYieldNgn,
            "AUTO_EXECUTED",
            result.stellarTxHash,
            now,
            now
          );
        autoExecutedCount++;
      } else {
        await this.db.db
          .prepare(
            `INSERT INTO agent_proposals (
              id, vault_id, action_type, title, reasoning, card_id, task_id,
              amount_ngn, projected_annual_yield_ngn, status, stellar_tx_hash,
              created_at, resolved_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            proposalId,
            vaultId,
            rec.actionType,
            rec.title,
            rec.reasoning,
            rec.cardId,
            null,
            rec.amountNgn,
            rec.projectedAnnualYieldNgn,
            "PENDING_APPROVAL",
            null,
            now,
            null
          );
        newProposalsCount++;
      }
    }

    return {
      newProposalsCount,
      autoExecutedCount,
      snapshot: await this.getDashboardSnapshot(vaultId),
    };
  }

  public async approveProposal(
    vaultId: string,
    proposalId: string,
    cancellationMemo?: string
  ): Promise<DashboardSnapshot> {
    const proposal = (await this.listProposals(vaultId)).find(
      (p) => p.id === proposalId
    );
    if (!proposal) throw new Error("Proposal not found.");
    if (proposal.status !== "PENDING_APPROVAL") {
      return await this.getDashboardSnapshot(vaultId);
    }

    let txHash: string | null = null;

    if (
      (proposal.actionType === "FREEZE_AND_SWEEP" ||
        proposal.actionType === "FREEZE_CARD" ||
        proposal.actionType === "SWEEP_TO_YIELD") &&
      proposal.cardId
    ) {
      const res = await this.freezeCardAndOptionalSweep(
        vaultId,
        proposal.cardId,
        proposal.actionType !== "FREEZE_CARD",
        cancellationMemo
      );
      txHash = res.stellarTxHash;
    } else if (proposal.actionType === "RUN_TASK" && proposal.taskId) {
      const taskId = proposal.taskId;
      await this.db.db.transaction(async () => {
        await this.db.db.lockRow("vaults", vaultId);
        // Claim once. A failed balance check rolls the claim back.
        const claim = await this.db.db.prepare(
          "UPDATE agent_proposals SET status = 'APPROVED', resolved_at = ? WHERE id = ? AND vault_id = ? AND status = 'PENDING_APPROVAL'"
        ).run(new Date().toISOString(), proposalId, vaultId);
        if (claim.changes) await this.executeTaskNow(vaultId, taskId, proposalId);
      });
      return this.getDashboardSnapshot(vaultId);
    }

    await this.db.db
      .prepare(
        "UPDATE agent_proposals SET status = 'APPROVED', stellar_tx_hash = ?, resolved_at = ? WHERE id = ?"
      )
      .run(txHash, new Date().toISOString(), proposalId);

    return await this.getDashboardSnapshot(vaultId);
  }

  public async rejectProposal(
    vaultId: string,
    proposalId: string
  ): Promise<DashboardSnapshot> {
    await this.getVaultRowOrThrow(vaultId);
    await this.db.db
      .prepare(
        "UPDATE agent_proposals SET status = 'REJECTED', resolved_at = ? WHERE id = ? AND vault_id = ? AND status = 'PENDING_APPROVAL'"
      )
      .run(new Date().toISOString(), proposalId, vaultId);
    return await this.getDashboardSnapshot(vaultId);
  }

  public async createTask(
    vaultId: string,
    input: {
      title: string;
      tag: string;
      taskType: TaskType;
      linkedCardId?: string | null;
      schedule: TaskSchedule;
      recipients: TaskRecipient[];
    }
  ): Promise<DashboardSnapshot> {
    await this.getVaultRowOrThrow(vaultId);
    payoutDestinations(input.recipients);
    const total = input.recipients.reduce((sum, r) => sum + Math.round(r.amountNgn * 100), 0) / 100;
    const now = new Date().toISOString();

    await this.db.db
      .prepare(
        `INSERT INTO agent_tasks (
          id, vault_id, title, tag, task_type, linked_card_id, schedule,
          recipients_json, total_amount_ngn, status, last_run_at, last_tx_hash, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        this.db.generateId("task"),
        vaultId,
        input.title,
        input.tag,
        input.taskType,
        input.linkedCardId ?? null,
        input.schedule,
        JSON.stringify(input.recipients),
        total,
        "ACTIVE",
        null,
        null,
        now
      );

    return await this.getDashboardSnapshot(vaultId);
  }

  public async deleteTask(vaultId: string, taskId: string): Promise<DashboardSnapshot> {
    await this.db.db.transaction(async () => {
      await this.db.db.lockRow("vaults", vaultId);
      const alloc = (await this.db.db
        .prepare("SELECT allocated_kobo FROM autopilot_allocations WHERE vault_id = ? AND task_id = ?")
        .get(vaultId, taskId)) as { allocated_kobo?: number } | undefined;
      const refundKobo = Math.max(0, Math.round(Number(alloc?.allocated_kobo ?? 0)));
      if (refundKobo > 0) {
        await this.db.db
          .prepare("UPDATE vaults SET main_balance_ngn = main_balance_ngn + ? WHERE id = ?")
          .run(refundKobo / 100, vaultId);
      }
      await this.db.db.prepare(
        "UPDATE agent_proposals SET status = 'REJECTED', resolved_at = ? WHERE vault_id = ? AND task_id = ? AND status = 'PENDING_APPROVAL'"
      ).run(new Date().toISOString(), vaultId, taskId);
      await this.db.db.prepare("DELETE FROM agent_tasks WHERE id = ? AND vault_id = ?").run(taskId, vaultId);
    });
    return await this.getDashboardSnapshot(vaultId);
  }

  public async parseRawBatchList(
    rawText: string,
    taskType: TaskType,
    defaultAmountNgn: number
  ) {
    return this.ai.parseRawBatchList(rawText, taskType, defaultAmountNgn);
  }

  public async triggerTask(
    vaultId: string,
    taskId: string
  ): Promise<{
    mode: "EXECUTED" | "QUEUED_FOR_APPROVAL";
    stellarTxHash: string | null;
    receiptUrl: string | null;
    snapshot: DashboardSnapshot;
  }> {
    const result = await this.db.db.transaction(async () => {
      await this.db.db.lockRow("vaults", vaultId);
      return this.triggerLocked(vaultId, taskId);
    });
    return { ...result, snapshot: await this.getDashboardSnapshot(vaultId) };
  }

  private async triggerLocked(vaultId: string, taskId: string) {
    const vaultRow = await this.getVaultRowOrThrow(vaultId);
    const task = (await this.listTasks(vaultId)).find((t) => t.id === taskId);
    if (!task) throw new Error("Task not found.");

    const turboPolicy: TurboPolicy | null = vaultRow.turbo_policy_json
      ? (JSON.parse(vaultRow.turbo_policy_json) as TurboPolicy)
      : null;

    if (task.status !== "ACTIVE") throw new Error("Only active bills can be paid.");
    const monthStart = new Date().toISOString().slice(0, 7) + "-01T00:00:00.000Z";
    const month = turboPolicy && await this.db.db.prepare(
      "SELECT SUM(amount_ngn) AS spent FROM ledger_transactions WHERE vault_id = ? AND kind = 'TASK_BATCH_PAYOUT' AND status IN ('SIMULATED','SETTLED') AND created_at >= ?"
    ).get(vaultId, monthStart);
    const turboAllows =
      vaultRow.autonomy_mode === "TURBO" &&
      turboPolicy !== null &&
      !turboPolicy.killSwitchActive &&
      turboPolicy.allowedTags.includes(task.tag) &&
      Math.round(Number(month?.spent ?? 0) * 100) + Math.round(task.totalAmountNgn * 100) <= Math.round(turboPolicy.maxMonthlyNgn * 100) &&
      task.totalAmountNgn <= turboPolicy.maxPerTxNgn;

    if (!turboAllows) {
      const pending = await this.db.db.prepare(
        "SELECT id FROM agent_proposals WHERE vault_id = ? AND task_id = ? AND action_type = 'RUN_TASK' AND status = 'PENDING_APPROVAL'"
      ).get(vaultId, taskId);
      if (pending) return { mode: "QUEUED_FOR_APPROVAL" as const, stellarTxHash: null, receiptUrl: null };
      const now = new Date().toISOString();
      await this.db.db
        .prepare(
          `INSERT INTO agent_proposals (
            id, vault_id, action_type, title, reasoning, card_id, task_id,
            amount_ngn, projected_annual_yield_ngn, status, stellar_tx_hash,
            created_at, resolved_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          this.db.generateId("prop"),
          vaultId,
          "RUN_TASK",
          `₦${task.totalAmountNgn.toLocaleString("en-NG")} · "${task.title}" (${task.recipients.length} recipient${task.recipients.length === 1 ? "" : "s"})`,
          [payoutDestinations(task.recipients) ? "Stellar Testnet" : "Simulation only. No funds will be sent.", ...paymentSummary(task.recipients)].join("\n"),
          task.linkedCardId,
          task.id,
          task.totalAmountNgn,
          0,
          "PENDING_APPROVAL",
          null,
          now,
          null
        );

      return {
        mode: "QUEUED_FOR_APPROVAL" as const,
        stellarTxHash: null,
        receiptUrl: null,
      };
    }

    const res = await this.executeTaskNow(vaultId, taskId);
    return { mode: "EXECUTED" as const, ...res };
  }

  private async executeTaskNow(
    vaultId: string,
    taskId: string,
    proposalId?: string
  ): Promise<{
    stellarTxHash: string | null;
    receiptUrl: string | null;
  }> {
    const vaultRow = await this.getVaultRowOrThrow(vaultId);
    const task = (await this.listTasks(vaultId)).find((t) => t.id === taskId);
    if (!task || task.status !== "ACTIVE") throw new Error("Only active bills can be paid.");

    // Apply the same bill-specific reservation for manual and Ask First approvals.
    const allocation = await this.db.db.prepare(
      "SELECT allocated_kobo FROM autopilot_allocations WHERE vault_id = ? AND task_id = ?"
    ).get(vaultId,taskId);
    const cost = Math.round(task.totalAmountNgn * 100);
    const reserved = Math.min(cost, Number(allocation?.allocated_kobo ?? 0));
    if (cost - reserved > Math.round(Number(vaultRow.main_balance_ngn) * 100)) {
      throw new Error(
        "Insufficient Main Vault balance to execute this tagged task."
      );
    }

    const addresses = payoutDestinations(task.recipients);
    const settlement = await this.stellar.submitAtomicBatchPayout({
      mainSecretKey: decryptWalletSecret(vaultRow.stellar_secret_key, vaultSecretAad(vaultId, "stellar")),
      tag: task.tag,
      recipients: task.recipients,
    });
    if (addresses && (!settlement.settledOnChain || !settlement.txHash)) throw new Error("No Stellar confirmation. Check the payment before retrying.");

    const now = new Date().toISOString();

    await this.db.db
      .prepare(
        "UPDATE vaults SET main_balance_ngn = main_balance_ngn - ? WHERE id = ?"
      )
      .run((cost - reserved) / 100, vaultId);
    if (reserved > 0) {
      await this.db.db.prepare(
        "UPDATE autopilot_allocations SET allocated_kobo = allocated_kobo - ?, updated_at = ? WHERE vault_id = ? AND task_id = ?"
      ).run(reserved,now,vaultId,taskId);
    }
    await this.db.db.prepare(
      "UPDATE agent_proposals SET status = 'REJECTED', resolved_at = ? WHERE vault_id = ? AND task_id = ? AND action_type = 'RUN_TASK' AND status = 'PENDING_APPROVAL'"
    ).run(now,vaultId,taskId);

    await this.db.db
      .prepare(
        `UPDATE agent_tasks
         SET last_run_at = ?, last_tx_hash = ?,
             status = CASE WHEN schedule = 'ONE_TIME' THEN 'COMPLETED' ELSE status END
         WHERE id = ?`
      )
      .run(now, settlement.txHash, taskId);

    // Store durable structured batch receipt via StorageProvider (R2/Cloudinary/Local)
    const receipt = await this.storage.putJsonReceipt(
      `batch_${task.id}_${Date.now()}.json`,
      {
        vaultId,
        taskId: task.id,
        title: task.title,
        tag: task.tag,
        taskType: task.taskType,
        executedAt: now,
        executionMode: proposalId ? "ASK_FIRST_APPROVED" : "TURBO_AUTONOMOUS",
        totalAmountNgn: task.totalAmountNgn,
        stellarTxHash: settlement.txHash,
        stellarExplorerUrl: settlement.explorerUrl,
        status: settlement.settledOnChain ? "SETTLED" : "SIMULATED",
        network: settlement.settledOnChain ? "Stellar Testnet" : null,
        recipients: paymentSummary(task.recipients),
      }
    ).catch(() => {
      // A receipt export failure must not undo a confirmed payment or invite a second debit.
      console.warn("Batch receipt export failed. Payment retained in the ledger.");
      return null;
    });

    await this.recordLedger({
      vaultId,
      kind: "TASK_BATCH_PAYOUT",
      amountXlm: addresses ? task.recipients.reduce((sum, r) => sum + payoutStroops(r.amountNgn), 0) / 1e7 : 0,
      title: `Executed "${task.title}" (${task.recipients.length} ${task.recipients.length === 1 ? "recipient" : "recipients"} · ${task.tag})`,
      amountNgn: task.totalAmountNgn,
      tag: task.tag,
      status: settlement.settledOnChain ? "SETTLED" : "SIMULATED",
      stellarTxHash: settlement.txHash,
      metadata: {
        taskId: task.id,
        proposalId,
        recipientCount: task.recipients.length,
        recipientSummary: paymentSummary(task.recipients),
        receiptUrl: receipt?.url ?? null,
        note: settlement.note,
      },
    });

    // Retire older duplicate requests, including a queue superseded by Turbo.
    await this.db.db.prepare(
      "UPDATE agent_proposals SET status = 'REJECTED', resolved_at = ? WHERE vault_id = ? AND task_id = ? AND action_type = 'RUN_TASK' AND status = 'PENDING_APPROVAL'"
    ).run(now, vaultId, taskId);
    if (proposalId) await this.db.db.prepare(
      "UPDATE agent_proposals SET stellar_tx_hash = ? WHERE id = ? AND vault_id = ?"
    ).run(settlement.txHash, proposalId, vaultId);
    return {
      stellarTxHash: settlement.txHash,
      receiptUrl: receipt?.url ?? null,
    };
  }

  public async signTurboAgreement(
    vaultId: string,
    input: {
      signerName: string;
      maxPerTxNgn: number;
      maxMonthlyNgn: number;
      allowedTags: string[];
    }
  ): Promise<DashboardSnapshot> {
    const vaultRow = await this.getVaultRowOrThrow(vaultId);
    const signedAt = new Date().toISOString();

    const canonicalPayload = JSON.stringify({
      vaultId,
      signerName: input.signerName,
      maxPerTxNgn: input.maxPerTxNgn,
      maxMonthlyNgn: input.maxMonthlyNgn,
      allowedTags: input.allowedTags,
      signedAt,
    });

    const { agreementHash, settlement } =
      await this.stellar.anchorTurboAgreement({
        mainSecretKey: decryptWalletSecret(vaultRow.stellar_secret_key, vaultSecretAad(vaultId, "stellar")),
        agreementPayload: canonicalPayload,
      });

    const policy: TurboPolicy = {
      signerName: input.signerName,
      maxPerTxNgn: input.maxPerTxNgn,
      maxMonthlyNgn: input.maxMonthlyNgn,
      allowedTags: input.allowedTags,
      signedAt,
      agreementHash,
      stellarTxHash: settlement.txHash,
      killSwitchActive: false,
    };

    await this.db.db
      .prepare(
        "UPDATE vaults SET autonomy_mode = 'TURBO', turbo_policy_json = ? WHERE id = ?"
      )
      .run(JSON.stringify(policy), vaultId);

    await this.recordLedger({
      vaultId,
      kind: "TURBO_AGREEMENT_ANCHOR",
      title: `Signed Turbo Autonomy Agreement (cap ₦${input.maxPerTxNgn.toLocaleString("en-NG")}/tx)`,
      amountNgn: 0,
      tag: "Autonomy Policy",
      status: settlement.settledOnChain ? "SETTLED" : "SIMULATED",
      stellarTxHash: settlement.txHash,
      metadata: { agreementHash, signerName: input.signerName },
    });

    return await this.getDashboardSnapshot(vaultId);
  }

  public async triggerKillSwitch(vaultId: string): Promise<DashboardSnapshot> {
    const vaultRow = await this.getVaultRowOrThrow(vaultId);
    const existingPolicy: TurboPolicy | null = vaultRow.turbo_policy_json
      ? (JSON.parse(vaultRow.turbo_policy_json) as TurboPolicy)
      : null;

    const settlement = await this.stellar.anchorKillSwitchRevocation(
      decryptWalletSecret(vaultRow.stellar_secret_key, vaultSecretAad(vaultId, "stellar"))
    );

    const updatedPolicy = existingPolicy
      ? { ...existingPolicy, killSwitchActive: true }
      : null;

    await this.db.db
      .prepare(
        "UPDATE vaults SET autonomy_mode = 'ASK_FIRST', turbo_policy_json = ? WHERE id = ?"
      )
      .run(updatedPolicy ? JSON.stringify(updatedPolicy) : null, vaultId);

    await this.recordLedger({
      vaultId,
      kind: "KILL_SWITCH_REVOKE",
      title: "Emergency Kill Switch activated — Autonomous Turbo Mode revoked",
      amountNgn: 0,
      tag: "Security",
      status: settlement.settledOnChain ? "SETTLED" : "SIMULATED",
      stellarTxHash: settlement.txHash,
      metadata: { note: settlement.note },
    });

    return await this.getDashboardSnapshot(vaultId);
  }

  private async getVaultRowOrThrow(vaultId: string): Promise<VaultRow> {
    const row = await this.db.db
      .prepare("SELECT * FROM vaults WHERE id = ?")
      .get(vaultId) as unknown as VaultRow | undefined;
    if (!row) throw new Error(`Vault ${vaultId} not found.`);
    return row;
  }

  private async getCardOrThrow(vaultId: string, cardId: string): Promise<VirtualSubCard> {
    const card = (await this.listCards(vaultId)).find((c) => c.id === cardId);
    if (!card) throw new Error(`Sub-card ${cardId} not found.`);
    return card;
  }

  private async listCards(vaultId: string): Promise<VirtualSubCard[]> {
    const rows = await this.db.db
      .prepare(
        "SELECT * FROM sub_cards WHERE vault_id = ? ORDER BY slot_index ASC"
      )
      .all(vaultId) as Array<Record<string, unknown>>;

    return rows.map((r) => {
      const linkedService = String(r.linked_service);
      let allowedMerchants: string[] = [linkedService];
      if (r.allowed_merchants_json) {
        try {
          const parsed = JSON.parse(String(r.allowed_merchants_json));
          if (Array.isArray(parsed) && parsed.length > 0) {
            allowedMerchants = parsed.map(String);
          }
        } catch {
          allowedMerchants = [linkedService];
        }
      } else {
        const lower = linkedService.toLowerCase();
        if (lower.includes("spotify")) allowedMerchants = ["Spotify", "Netflix"];
        else if (lower.includes("adobe")) allowedMerchants = ["Adobe CC", "CapCut"];
        else if (lower.includes("instagram")) allowedMerchants = ["Instagram", "X"];
        else if (lower.includes("airtel")) allowedMerchants = ["Airtel Home Wi-Fi"];
      }
      return {
      id: String(r.id),
      vaultId: String(r.vault_id),
      slotIndex: Number(r.slot_index),
      label: String(r.label),
      category: String(r.category) as CardCategory,
      linkedService,
      allowedMerchants,
      tag: String(r.tag),
      maskedPan: String(r.masked_pan),
      fullPseudoPan: String(r.full_pseudo_pan),
      last4: String(r.last4),
      expiry: String(r.expiry),
      cvv: String(r.cvv),
      accentTone: String(r.accent_tone) as VirtualSubCard["accentTone"],
      monthlyBudgetNgn: Number(r.monthly_budget_ngn),
      allocatedBalanceNgn: Number(r.allocated_balance_ngn),
      spentThisMonthNgn: Number(r.spent_this_month_ngn),
      status: String(r.status) as CardStatus,
      inactivityThresholdDays: Number(r.inactivity_threshold_days),
      nextBillingDate: String(r.next_billing_date),
      autoSweepEnabled: Boolean(r.auto_sweep_enabled),
      isFreeTrial: Boolean(r.is_free_trial),
      trialDaysTotal:
        r.trial_days_total !== null && r.trial_days_total !== undefined
          ? Number(r.trial_days_total)
          : null,
      trialDaysRemaining:
        r.trial_days_remaining !== null && r.trial_days_remaining !== undefined
          ? Number(r.trial_days_remaining)
          : null,
      cancellationMemo: r.cancellation_memo ? String(r.cancellation_memo) : null,
      cheaperAlternative: suggestCheaperAlternative(
        linkedService,
        Number(r.monthly_budget_ngn)
      ),
      activity: JSON.parse(String(r.activity_json)) as ActivitySignal,
      createdAt: String(r.created_at),
      };
    });
  }

  private async listTasks(vaultId: string): Promise<AgentTask[]> {
    const rows = await this.db.db
      .prepare(
        "SELECT * FROM agent_tasks WHERE vault_id = ? ORDER BY created_at DESC"
      )
      .all(vaultId) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      vaultId: String(r.vault_id),
      title: String(r.title),
      tag: String(r.tag),
      taskType: String(r.task_type) as TaskType,
      linkedCardId: r.linked_card_id ? String(r.linked_card_id) : null,
      schedule: String(r.schedule) as TaskSchedule,
      recipients: JSON.parse(String(r.recipients_json)) as TaskRecipient[],
      totalAmountNgn: Number(r.total_amount_ngn),
      status: String(r.status) as AgentTask["status"],
      lastRunAt: r.last_run_at ? String(r.last_run_at) : null,
      lastTxHash: r.last_tx_hash ? String(r.last_tx_hash) : null,
      createdAt: String(r.created_at),
    }));
  }

  private async listProposals(vaultId: string): Promise<AgentProposal[]> {
    const rows = await this.db.db
      .prepare(
        "SELECT * FROM agent_proposals WHERE vault_id = ? AND (status = 'PENDING_APPROVAL' OR id IN (SELECT id FROM agent_proposals WHERE vault_id = ? ORDER BY created_at DESC LIMIT 30)) ORDER BY created_at DESC"
      )
      .all(vaultId, vaultId) as Array<Record<string, unknown>>;

    const cardsById = new Map((await this.listCards(vaultId)).map((c) => [c.id, c]));

    return rows.map((r) => {
      const cardId = r.card_id ? String(r.card_id) : null;
      const linkedCard = cardId ? cardsById.get(cardId) : undefined;
      return {
        id: String(r.id),
        vaultId: String(r.vault_id),
        actionType: String(r.action_type) as AgentProposal["actionType"],
        title: String(r.title),
        reasoning: String(r.reasoning),
        cardId,
        taskId: r.task_id ? String(r.task_id) : null,
        amountNgn: Number(r.amount_ngn),
        projectedAnnualYieldNgn: Number(r.projected_annual_yield_ngn),
        isFreeTrialAlert: Boolean(
          linkedCard?.isFreeTrial ||
            String(r.title).toLowerCase().includes("free trial")
        ),
        cheaperAlternative: linkedCard?.cheaperAlternative ?? null,
        status: String(r.status) as AgentProposal["status"],
        stellarTxHash: r.stellar_tx_hash ? String(r.stellar_tx_hash) : null,
        createdAt: String(r.created_at),
        resolvedAt: r.resolved_at ? String(r.resolved_at) : null,
      };
    });
  }

  private async listTransactions(vaultId: string, simulations = false): Promise<LedgerTransaction[]> {
    const rows = await this.db.db
      .prepare(
        simulations
          ? "SELECT * FROM ledger_transactions WHERE vault_id = ? AND kind = 'BOB_WALLET_SIMULATION' ORDER BY created_at DESC"
          : "SELECT * FROM ledger_transactions WHERE vault_id = ? ORDER BY created_at DESC LIMIT 40"
      )
      .all(vaultId) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      vaultId: String(r.vault_id),
      kind: String(r.kind) as LedgerTransaction["kind"],
      title: String(r.title),
      amountNgn: Number(r.amount_ngn),
      amountXlm: Number(r.amount_xlm),
      tag: String(r.tag),
      status: String(r.status) as LedgerTransaction["status"],
      stellarTxHash: r.stellar_tx_hash ? String(r.stellar_tx_hash) : null,
      stellarExplorerUrl: r.stellar_explorer_url
        ? String(r.stellar_explorer_url)
        : null,
      metadata: r.metadata_json
        ? (JSON.parse(String(r.metadata_json)) as Record<string, unknown>)
        : undefined,
      createdAt: String(r.created_at),
    }));
  }

  private async recordLedger(entry: {
    id?: string;
    vaultId: string;
    kind: LedgerTransaction["kind"];
    amountXlm?: number;
    title: string;
    amountNgn: number;
    tag: string;
    status: LedgerTransaction["status"];
    stellarTxHash: string | null;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    await this.db.db
      .prepare(
        `INSERT INTO ledger_transactions (
          id, vault_id, kind, title, amount_ngn, amount_xlm, tag,
          status, stellar_tx_hash, stellar_explorer_url, metadata_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        entry.id ?? this.db.generateId("tx"),
        entry.vaultId,
        entry.kind,
        entry.title,
        entry.amountNgn,
        entry.amountXlm ?? ngnToXlm(entry.amountNgn),
        entry.tag,
        entry.status,
        entry.stellarTxHash,
        stellarExplorerTxUrl(entry.stellarTxHash),
        entry.metadata ? JSON.stringify(entry.metadata) : null,
        new Date().toISOString()
      );
  }
}
