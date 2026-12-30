import crypto from "node:crypto";
import {
  Account,
  Asset,
  Memo,
  Networks,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import {
  stellarExplorerTxUrl,
  type PayoutAttemptRecord,
  type PayoutAttemptStatus,
  type ProjectInvoiceRecord,
  type ProjectInvoiceStatus,
  type VerifiedPaymentOperation,
  type WalletReserveSnapshot,
} from "@payfair/shared";
import type { PayFairDatabase } from "../db/database.js";
import type {
  HorizonAccountSnapshot,
  HorizonIncomingPayment,
  HorizonVerifiedTransaction,
} from "../providers/stellar.js";
import {
  ProjectFinanceConflictError,
  ProjectFinanceNotFoundError,
  ProjectFinanceService,
} from "./projectFinanceService.js";
import {
  computeWalletSpendable,
  formatStroopsToStellarAmount,
  formatStroopsToXlm,
  parseStroopsString,
  parseXlmToStroops,
  validateStellarRecipientAddress,
} from "./stellarFinanceEngine.js";

export interface StellarLedgerClient {
  getTestnetAccountSnapshot(publicKey: string): Promise<HorizonAccountSnapshot | null>;
  submitSignedTransactionXdr(signedXdr: string): Promise<{ hash: string; timedOut: boolean }>;
  getConfirmedTransactionOperations(txHash: string): Promise<HorizonVerifiedTransaction | null>;
  getIncomingAccountPayments(publicKey: string, limit?: number): Promise<HorizonIncomingPayment[]>;
}

const TX_TIMEOUT_SECONDS = 180;

export class ProjectSettlementService {
  constructor(
    private readonly database: PayFairDatabase,
    private readonly projects: ProjectFinanceService,
    private readonly ledger: StellarLedgerClient
  ) {}

  private mapAttempt(row: Record<string, unknown>): PayoutAttemptRecord {
    const maxFee = parseStroopsString(String(row.max_fee_stroops ?? "0"));
    const chargedFee =
      row.charged_fee_stroops !== null && row.charged_fee_stroops !== undefined
        ? parseStroopsString(String(row.charged_fee_stroops))
        : null;
    let verifiedOperations: VerifiedPaymentOperation[] = [];
    if (row.verified_operations_json) {
      try {
        verifiedOperations = JSON.parse(String(row.verified_operations_json));
      } catch {
        verifiedOperations = [];
      }
    }
    return {
      id: String(row.id),
      vaultId: String(row.vault_id),
      projectId: String(row.project_id),
      draftId: String(row.draft_id),
      draftVersion: Number(row.draft_version),
      approvalHash: String(row.approval_hash),
      network: "STELLAR_TESTNET",
      sourceAccount: String(row.source_account),
      expectedTxHash: String(row.expected_tx_hash),
      unsignedXdr: String(row.unsigned_xdr),
      memoText: String(row.memo_text),
      maxFeeStroops: maxFee.toString(),
      maxFeeXlm: formatStroopsToXlm(maxFee),
      chargedFeeStroops: chargedFee !== null ? chargedFee.toString() : null,
      chargedFeeXlm: chargedFee !== null ? formatStroopsToXlm(chargedFee) : null,
      sequence: String(row.sequence),
      timeBoundsMax: Number(row.time_bounds_max),
      status: String(row.status) as PayoutAttemptStatus,
      submittedTxHash: row.submitted_tx_hash ? String(row.submitted_tx_hash) : null,
      ledger: row.ledger !== null && row.ledger !== undefined ? Number(row.ledger) : null,
      explorerUrl: row.explorer_url ? String(row.explorer_url) : null,
      verifiedOperations,
      errorMessage: row.error_message ? String(row.error_message) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  private mapInvoice(row: Record<string, unknown>, projectName: string): ProjectInvoiceRecord {
    const amt = parseStroopsString(String(row.amount_stroops ?? "0"));
    return {
      id: String(row.id),
      vaultId: String(row.vault_id),
      projectId: String(row.project_id),
      projectName,
      reference: String(row.reference),
      destinationAddress: String(row.destination_address),
      asset: "XLM",
      amountStroops: amt.toString(),
      amountXlm: formatStroopsToXlm(amt),
      clientLabel: row.client_label ? String(row.client_label) : null,
      description: row.description ? String(row.description) : null,
      status: String(row.status) as ProjectInvoiceStatus,
      matchedTxHash: row.matched_tx_hash ? String(row.matched_tx_hash) : null,
      matchedOperationId: row.matched_operation_id ? String(row.matched_operation_id) : null,
      matchedAt: row.matched_at ? String(row.matched_at) : null,
      explorerUrl: row.explorer_url ? String(row.explorer_url) : null,
      notificationSent: Boolean(Number(row.notification_sent)),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  /**
   * Returns server-trusted Stellar Testnet reserve & spendable snapshot for a specific signing account,
   * factoring in base reserve, subentries, sponsorships, selling liabilities, and pending reservations.
   */
  async getAccountReserveSnapshot(
    vaultId: string,
    publicKey: string,
    excludeDraftId?: string
  ): Promise<WalletReserveSnapshot | null> {
    const validatedKey = validateStellarRecipientAddress(publicKey);
    const snap = await this.ledger.getTestnetAccountSnapshot(validatedKey);
    if (!snap) return null;
    const pendingReservationsStroops = await this.projects.getOtherApprovedReservationsStroops(vaultId, {
      excludeDraftId,
    });
    const balance = computeWalletSpendable({
      totalStroops: snap.totalStroops,
      subentryCount: snap.subentryCount,
      numSponsoring: snap.numSponsoring,
      numSponsored: snap.numSponsored,
      sellingLiabilitiesStroops: snap.sellingLiabilitiesStroops,
      pendingReservationsStroops,
      baseReserveStroops: snap.baseReserveStroops,
      baseFeeStroops: snap.baseFeeStroops,
      maxFeeStroops: snap.maxFeeStroops,
      sequence: snap.sequence,
    });
    return { ...balance, assets: snap.assets ?? [] };
  }

  /**
   * Builds and persists an unsigned Stellar Testnet transaction (single payment or classic atomic batch)
   * bound to the frozen approved draft version + exact source account snapshot.
   */
  async preparePayoutTransaction(
    vaultId: string,
    draftId: string,
    input: { expectedVersion: number; sourceAccount: string; nowSeconds?: number }
  ): Promise<{ attempt: PayoutAttemptRecord; networkPassphrase: string }> {
    const sourceAccount = validateStellarRecipientAddress(input.sourceAccount);
    if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) {
      throw new Error("expectedVersion is required to prepare a Stellar transaction.");
    }

    const snap = await this.ledger.getTestnetAccountSnapshot(sourceAccount);
    if (!snap) {
      throw new ProjectFinanceConflictError(
        "Signing account is not funded or unavailable on Stellar Testnet. Fund the wallet before signing."
      );
    }

    const nowSec = input.nowSeconds ?? Math.floor(Date.now() / 1000);
    const maxTime = nowSec + TX_TIMEOUT_SECONDS;

    const attemptId = await this.database.db.transaction(async () => {
      const draft = await this.projects.getPayoutDraft(vaultId, draftId);
      if (!draft) throw new ProjectFinanceNotFoundError("Payout draft not found for this account.");
      if (draft.projectId === "direct_" + vaultId) {
        const owner = await this.database.db.prepare("SELECT stellar_public_key FROM vaults WHERE id = ?").get(vaultId);
        if (owner?.stellar_public_key !== sourceAccount || !draft.walletBalanceVerified)
          throw new ProjectFinanceConflictError("Verify the connected Stellar Testnet wallet before preparing a direct transfer.");
      }
      if (draft.status !== "APPROVED_FOR_SIGNING" || !draft.approvalHash) {
        throw new ProjectFinanceConflictError(
          "Approve the reviewed payout draft before preparing a Stellar Testnet transaction."
        );
      }
      if (draft.version !== input.expectedVersion) {
        throw new ProjectFinanceConflictError(
          `Draft version mismatch (expected v${input.expectedVersion}, current v${draft.version}). Review and approve the latest version.`
        );
      }
      if (draft.unverifiedRecipients.length > 0) {
        throw new ProjectFinanceConflictError(
          `Cannot prepare transaction with unverified recipients: ${draft.unverifiedRecipients.join(", ")}.`
        );
      }

      // Block blind duplicate preparation if a pending submission already exists for this draft
      const activeAttempt = await this.database.db
        .prepare(
          `SELECT * FROM payout_attempts
           WHERE vault_id = ? AND draft_id = ? AND status IN ('SUBMITTED_PENDING', 'CONFIRMED')
           ORDER BY created_at DESC LIMIT 1`
        )
        .get(vaultId, draftId);
      if (activeAttempt) {
        const st = String(activeAttempt.status);
        throw new ProjectFinanceConflictError(
          st === "CONFIRMED"
            ? `This payout draft is already confirmed on Stellar Testnet (${activeAttempt.submitted_tx_hash}).`
            : `A signed submission (${activeAttempt.expected_tx_hash}) is already pending reconciliation. Reconcile status before attempting another payment.`
        );
      }

      // Enforce BOTH project allocation AND live signing account spendable balance
      const perOpFee = snap.maxFeeStroops > snap.baseFeeStroops ? snap.maxFeeStroops : snap.baseFeeStroops;
      const totalMaxFeeStroops = perOpFee * BigInt(draft.recipients.length);
      const totalNeededStroops = parseStroopsString(draft.totalStroops) + totalMaxFeeStroops;

      const pendingOtherVault = await this.projects.getOtherApprovedReservationsStroops(vaultId, {
        excludeDraftId: draftId,
      });
      const walletSpendable = computeWalletSpendable({
        totalStroops: snap.totalStroops,
        subentryCount: snap.subentryCount,
        numSponsoring: snap.numSponsoring,
        numSponsored: snap.numSponsored,
        sellingLiabilitiesStroops: snap.sellingLiabilitiesStroops,
        pendingReservationsStroops: pendingOtherVault,
        baseReserveStroops: snap.baseReserveStroops,
      });
      const walletAvailableStroops = parseStroopsString(walletSpendable.spendableStroops);
      const projectAvailableStroops = parseStroopsString(draft.projectAvailableStroops);

      if (totalNeededStroops > walletAvailableStroops) {
        throw new ProjectFinanceConflictError(
          `Insufficient Stellar Testnet spendable balance on ${sourceAccount.slice(0, 6)}…${sourceAccount.slice(-4)} (need ${formatStroopsToXlm(totalNeededStroops)} XLM incl. max fee, spendable ${walletSpendable.spendableXlm} XLM after reserves and pending reservations).`
        );
      }
      if (totalNeededStroops > projectAvailableStroops) {
        throw new ProjectFinanceConflictError(
          `Insufficient project allocation for "${draft.projectName}" (need ${formatStroopsToXlm(totalNeededStroops)} XLM incl. max fee, available ${draft.projectAvailableXlm} XLM).`
        );
      }

      const memoText = `PE:${draftId.slice(-8)}:v${draft.version}`.slice(0, 28);
      const account = new Account(sourceAccount, snap.sequence);
      const builder = new TransactionBuilder(account, {
        fee: perOpFee.toString(),
        networkPassphrase: Networks.TESTNET,
      }).addMemo(Memo.text(memoText));

      for (const r of draft.recipients) {
        builder.addOperation(
          Operation.payment({
            destination: r.stellarAddress,
            asset: Asset.native(),
            amount: formatStroopsToStellarAmount(parseStroopsString(r.amountStroops)),
          })
        );
      }

      const tx = builder.setTimeout(TX_TIMEOUT_SECONDS).build();
      const expectedTxHash = tx.hash().toString("hex");
      const unsignedXdr = tx.toXDR();

      const id = this.database.generateId("att");
      const now = new Date().toISOString();
      await this.database.db
        .prepare(
          `INSERT INTO payout_attempts
           (id, vault_id, project_id, draft_id, draft_version, approval_hash, network, source_account, expected_tx_hash, unsigned_xdr, memo_text, max_fee_stroops, sequence, time_bounds_max, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'STELLAR_TESTNET', ?, ?, ?, ?, ?, ?, ?, 'PREPARED', ?, ?)`
        )
        .run(
          id,
          vaultId,
          draft.projectId,
          draftId,
          draft.version,
          draft.approvalHash,
          sourceAccount,
          expectedTxHash,
          unsignedXdr,
          memoText,
          totalMaxFeeStroops.toString(),
          snap.sequence,
          maxTime,
          now,
          now
        );
      return id;
    });

    const row = await this.database.db
      .prepare("SELECT * FROM payout_attempts WHERE vault_id = ? AND id = ?")
      .get(vaultId, attemptId);
    return { attempt: this.mapAttempt(row!), networkPassphrase: Networks.TESTNET };
  }

  /**
   * Marks a prepared attempt as REJECTED when the user declines signing in Freighter.
   */
  async markAttemptRejected(vaultId: string, attemptId: string, reason?: string): Promise<PayoutAttemptRecord> {
    const now = new Date().toISOString();
    const res = await this.database.db
      .prepare(
        `UPDATE payout_attempts
         SET status = 'REJECTED', error_message = ?, updated_at = ?
         WHERE vault_id = ? AND id = ? AND status = 'PREPARED'`
      )
      .run((reason || "Signature declined in wallet.").slice(0, 240), now, vaultId, attemptId);
    if (res.changes !== 1) {
      throw new ProjectFinanceConflictError("Attempt is not in a cancellable PREPARED state.");
    }
    const row = await this.database.db
      .prepare("SELECT * FROM payout_attempts WHERE vault_id = ? AND id = ?")
      .get(vaultId, attemptId);
    return this.mapAttempt(row!);
  }

  /**
   * Validates the signed XDR against the exact frozen attempt (network, hash, signatures, draft state),
   * submits to Stellar Testnet, and verifies exact ledger operations before marking CONFIRMED.
   * Timeouts remain SUBMITTED_PENDING for reconciliation and never allow blind resubmission.
   */
  async submitSignedPayoutTransaction(
    vaultId: string,
    attemptId: string,
    signedXdr: string
  ): Promise<PayoutAttemptRecord> {
    const row = await this.database.db
      .prepare("SELECT * FROM payout_attempts WHERE vault_id = ? AND id = ?")
      .get(vaultId, attemptId);
    if (!row) throw new ProjectFinanceNotFoundError("Payment attempt not found.");
    const attempt = this.mapAttempt(row);

    if (attempt.status === "CONFIRMED") return attempt;
    if (attempt.status === "SUBMITTED_PENDING") {
      return this.reconcilePayoutAttempt(vaultId, attemptId);
    }
    if (attempt.status !== "PREPARED") {
      throw new ProjectFinanceConflictError(`Cannot submit attempt in status ${attempt.status}.`);
    }

    // Verify signed XDR belongs to Stellar Testnet and matches exact frozen hash
    let signedTx: ReturnType<typeof TransactionBuilder.fromXDR>;
    try {
      signedTx = TransactionBuilder.fromXDR(signedXdr.trim(), Networks.TESTNET);
    } catch {
      throw new ProjectFinanceConflictError(
        "Signed transaction is invalid or was signed on the wrong Stellar network. Switch Freighter to Stellar Testnet."
      );
    }
    const signedHash = signedTx.hash().toString("hex");
    if (signedHash !== attempt.expectedTxHash) {
      throw new ProjectFinanceConflictError(
        "Signed transaction hash does not match the reviewed Stellar Testnet transaction. Possible network or payload mismatch."
      );
    }
    if (!("signatures" in signedTx) || signedTx.signatures.length === 0) {
      throw new ProjectFinanceConflictError("Transaction is missing a wallet signature.");
    }

    // Re-verify draft was NOT modified or cancelled while user was in wallet
    const draft = await this.projects.getPayoutDraft(vaultId, attempt.draftId);
    if (
      !draft ||
      draft.status !== "APPROVED_FOR_SIGNING" ||
      draft.version !== attempt.draftVersion ||
      draft.approvalHash !== attempt.approvalHash ||
      draft.unverifiedRecipients.length > 0
    ) {
      throw new ProjectFinanceConflictError(
        "Draft or recipient verification changed after preparation. Prepare a fresh review before signing."
      );
    }

    // Atomically lock attempt as SUBMITTED_PENDING before network I/O to prevent double-clicks
    const now = new Date().toISOString();
    const lockRes = await this.database.db
      .prepare(
        `UPDATE payout_attempts
         SET status = 'SUBMITTED_PENDING', submitted_tx_hash = ?, updated_at = ?
         WHERE vault_id = ? AND id = ? AND status = 'PREPARED'`
      )
      .run(signedHash, now, vaultId, attemptId);
    if (lockRes.changes !== 1) {
      throw new ProjectFinanceConflictError("Duplicate submission prevented — attempt is already submitted.");
    }

    try {
      const submitRes = await this.ledger.submitSignedTransactionXdr(signedXdr.trim());
      if (submitRes.timedOut) {
        const ts = new Date().toISOString();
        await this.database.db
          .prepare(
            `UPDATE payout_attempts
             SET error_message = ?, updated_at = ?
             WHERE vault_id = ? AND id = ? AND status = 'SUBMITTED_PENDING'`
          )
          .run(
            "Submission timed out on Stellar Testnet. Payment is pending reconciliation — do not resend blindly.",
            ts,
            vaultId,
            attemptId
          );
        const updated = await this.database.db
          .prepare("SELECT * FROM payout_attempts WHERE vault_id = ? AND id = ?")
          .get(vaultId, attemptId);
        return this.mapAttempt(updated!);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Stellar Testnet submission failed.";
      const ts = new Date().toISOString();
      await this.database.db
        .prepare(
          `UPDATE payout_attempts
           SET status = 'FAILED', error_message = ?, updated_at = ?
           WHERE vault_id = ? AND id = ? AND status = 'SUBMITTED_PENDING'`
        )
        .run(msg.slice(0, 240), ts, vaultId, attemptId);
      const updated = await this.database.db
        .prepare("SELECT * FROM payout_attempts WHERE vault_id = ? AND id = ?")
        .get(vaultId, attemptId);
      return this.mapAttempt(updated!);
    }

    // Never trust submit callback alone — reconcile directly against Stellar Testnet ledger operations!
    return this.reconcilePayoutAttempt(vaultId, attemptId);
  }

  /**
   * Reconciles a SUBMITTED_PENDING attempt against Stellar Testnet Horizon transaction + operations.
   * Confirms ONLY if tx.successful === true AND every recipient operation matches destination, native XLM, and exact stroops.
   */
  async reconcilePayoutAttempt(vaultId: string, attemptId: string): Promise<PayoutAttemptRecord> {
    const row = await this.database.db
      .prepare("SELECT * FROM payout_attempts WHERE vault_id = ? AND id = ?")
      .get(vaultId, attemptId);
    if (!row) throw new ProjectFinanceNotFoundError("Payment attempt not found.");
    const attempt = this.mapAttempt(row);
    if (attempt.status === "CONFIRMED") return attempt;
    const txHash = attempt.submittedTxHash || attempt.expectedTxHash;

    const ledgerTx = await this.ledger.getConfirmedTransactionOperations(txHash);
    if (!ledgerTx) {
      return attempt; // Still pending on ledger
    }

    const now = new Date().toISOString();
    if (!ledgerTx.successful) {
      await this.database.db
        .prepare(
          `UPDATE payout_attempts
           SET status = 'FAILED', ledger = ?, charged_fee_stroops = ?, explorer_url = ?, error_message = ?, updated_at = ?
           WHERE vault_id = ? AND id = ?`
        )
        .run(
          ledgerTx.ledger,
          ledgerTx.feeChargedStroops.toString(),
          stellarExplorerTxUrl(ledgerTx.hash),
          "Transaction failed on Stellar Testnet ledger.",
          now,
          vaultId,
          attemptId
        );
      const updated = await this.database.db
        .prepare("SELECT * FROM payout_attempts WHERE vault_id = ? AND id = ?")
        .get(vaultId, attemptId);
      return this.mapAttempt(updated!);
    }

    const draft = await this.projects.getPayoutDraft(vaultId, attempt.draftId);
    if (!draft) throw new ProjectFinanceNotFoundError("Associated payout draft not found.");

    // Verify EVERY recipient operation individually (never mark paid from tx hash alone!)
    const usedOpIds = new Set<string>();
    const verifiedOperations: VerifiedPaymentOperation[] = [];
    for (const rec of draft.recipients) {
      const expectedStroops = parseStroopsString(rec.amountStroops);
      const match = ledgerTx.operations.find(
        (op) =>
          !usedOpIds.has(op.id) &&
          op.type === "payment" &&
          op.assetType === "native" &&
          op.from === attempt.sourceAccount &&
          op.to === rec.stellarAddress &&
          op.amountStroops === expectedStroops
      );
      if (!match) {
        await this.database.db
          .prepare(
            `UPDATE payout_attempts
             SET status = 'FAILED', ledger = ?, charged_fee_stroops = ?, explorer_url = ?, error_message = ?, updated_at = ?
             WHERE vault_id = ? AND id = ?`
          )
          .run(
            ledgerTx.ledger,
            ledgerTx.feeChargedStroops.toString(),
            stellarExplorerTxUrl(ledgerTx.hash),
            `Ledger operation verification failed for ${rec.name} (${rec.stellarAddress.slice(0, 6)}…).`,
            now,
            vaultId,
            attemptId
          );
        const updated = await this.database.db
          .prepare("SELECT * FROM payout_attempts WHERE vault_id = ? AND id = ?")
          .get(vaultId, attemptId);
        return this.mapAttempt(updated!);
      }
      usedOpIds.add(match.id);
      verifiedOperations.push({
        operationId: match.id,
        from: match.from,
        to: match.to,
        recipientName: rec.name,
        asset: "XLM",
        amountStroops: match.amountStroops.toString(),
        amountXlm: formatStroopsToXlm(match.amountStroops),
      });
    }

    const explorerUrl = stellarExplorerTxUrl(ledgerTx.hash);
    await this.database.db
      .prepare(
        `UPDATE payout_attempts
         SET status = 'CONFIRMED', submitted_tx_hash = ?, ledger = ?, charged_fee_stroops = ?,
             explorer_url = ?, verified_operations_json = ?, error_message = NULL, updated_at = ?
         WHERE vault_id = ? AND id = ?`
      )
      .run(
        ledgerTx.hash,
        ledgerTx.ledger,
        ledgerTx.feeChargedStroops.toString(),
        explorerUrl,
        JSON.stringify(verifiedOperations),
        now,
        vaultId,
        attemptId
      );

    // Idempotently deduct confirmed principal payout from project allocation (fees tracked separately)
    if (attempt.projectId !== "direct_" + vaultId) await this.projects.recordAllocation(vaultId, attempt.projectId, {
      kind: "PAYOUT_DEDUCTION",
      amountXlm: formatStroopsToXlm(parseStroopsString(draft.totalStroops)).replace(/,/g, ""),
      note: `Confirmed Stellar Testnet payout (${verifiedOperations.length} op${verifiedOperations.length === 1 ? "" : "s"}, tx ${ledgerTx.hash.slice(0, 10)}…, fee ${formatStroopsToXlm(ledgerTx.feeChargedStroops)} XLM)`,
      idempotencyKey: `tx:${ledgerTx.hash}`,
    });

    const updated = await this.database.db
      .prepare("SELECT * FROM payout_attempts WHERE vault_id = ? AND id = ?")
      .get(vaultId, attemptId);
    return this.mapAttempt(updated!);
  }

  async listPayoutAttempts(vaultId: string, projectId?: string): Promise<PayoutAttemptRecord[]> {
    const rows = projectId
      ? await this.database.db
          .prepare("SELECT * FROM payout_attempts WHERE vault_id = ? AND project_id = ? ORDER BY created_at DESC")
          .all(vaultId, projectId)
      : await this.database.db
          .prepare("SELECT * FROM payout_attempts WHERE vault_id = ? ORDER BY created_at DESC")
          .all(vaultId);
    return rows.map((r) => this.mapAttempt(r));
  }

  // --- Gate 3: Client Invoices & Incoming Payment Matching ---

  async createInvoice(
    vaultId: string,
    projectId: string,
    input: {
      destinationAddress: string;
      amountXlm: string;
      clientLabel?: string | null;
      description?: string | null;
    }
  ): Promise<ProjectInvoiceRecord> {
    if (projectId === "direct_" + vaultId) throw Error("Choose a client project for invoices.");
    const project = await this.projects.getProject(vaultId, projectId);
    if (!project) throw new ProjectFinanceNotFoundError("Project not found for this account.");
    const destinationAddress = validateStellarRecipientAddress(input.destinationAddress);
    const amountStroops = parseXlmToStroops(input.amountXlm);
    const reference = `PE-INV-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
    const id = this.database.generateId("inv");
    const now = new Date().toISOString();

    await this.database.db
      .prepare(
        `INSERT INTO project_invoices
         (id, vault_id, project_id, reference, destination_address, asset, amount_stroops, client_label, description, status, notification_sent, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'XLM', ?, ?, ?, 'OPEN', 0, ?, ?)`
      )
      .run(
        id,
        vaultId,
        projectId,
        reference,
        destinationAddress,
        amountStroops.toString(),
        input.clientLabel?.trim().slice(0, 80) || null,
        input.description?.trim().slice(0, 200) || null,
        now,
        now
      );

    const row = await this.database.db
      .prepare("SELECT * FROM project_invoices WHERE vault_id = ? AND id = ?")
      .get(vaultId, id);
    return this.mapInvoice(row!, project.name);
  }

  async listInvoices(vaultId: string, projectId?: string): Promise<ProjectInvoiceRecord[]> {
    const projects = await this.projects.listProjects(vaultId);
    const nameById = new Map(projects.map((p) => [p.id, p.name]));
    const rows = projectId
      ? await this.database.db
          .prepare("SELECT * FROM project_invoices WHERE vault_id = ? AND project_id = ? ORDER BY created_at DESC")
          .all(vaultId, projectId)
      : await this.database.db
          .prepare("SELECT * FROM project_invoices WHERE vault_id = ? ORDER BY created_at DESC")
          .all(vaultId);
    return rows.map((r) => this.mapInvoice(r, nameById.get(String(r.project_id)) ?? "Project"));
  }

  /**
   * Reconciles incoming Stellar Testnet operations against an open invoice.
   * Deduplicates strictly by (STELLAR_TESTNET, operation_id), rejects wrong-asset/partial/overpaid/unmatched/ambiguous events,
   * credits the project idempotently, and emits an in-app notification exactly once.
   */
  async reconcileInvoicePayments(
    vaultId: string,
    invoiceId: string
  ): Promise<{
    invoice: ProjectInvoiceRecord;
    matched: boolean;
    deduplicated: boolean;
    notification: string | null;
    ignoredReasons: string[];
  }> {
    const row = await this.database.db
      .prepare("SELECT * FROM project_invoices WHERE vault_id = ? AND id = ?")
      .get(vaultId, invoiceId);
    if (!row) throw new ProjectFinanceNotFoundError("Invoice not found for this account.");
    const project = (await this.projects.getProject(vaultId, String(row.project_id)))!;
    const current = this.mapInvoice(row, project.name);

    if (current.status === "PAID") {
      return {
        invoice: current,
        matched: true,
        deduplicated: true,
        notification: null,
        ignoredReasons: [],
      };
    }
    if (current.status === "CANCELLED") {
      throw new ProjectFinanceConflictError("Cannot reconcile a cancelled invoice.");
    }

    const incoming = await this.ledger.getIncomingAccountPayments(current.destinationAddress, 30);
    const expectedStroops = parseStroopsString(current.amountStroops);
    const ignoredReasons: string[] = [];

    for (const op of incoming) {
      if (!op.transactionSuccessful) {
        ignoredReasons.push(`op:${op.operationId}:UNSUCCESSFUL`);
        continue;
      }
      if (op.to !== current.destinationAddress) {
        continue;
      }
      // Check deduplication by (STELLAR_TESTNET, operation_id)
      const seen = await this.database.db
        .prepare("SELECT status FROM project_invoice_events WHERE network = 'STELLAR_TESTNET' AND operation_id = ?")
        .get(op.operationId);
      if (seen) {
        ignoredReasons.push(`op:${op.operationId}:DUPLICATE`);
        continue;
      }

      const memo = (op.memo ?? "").trim();
      if (memo !== current.reference) {
        ignoredReasons.push(`op:${op.operationId}:UNMATCHED_REFERENCE`);
        continue;
      }
      if (op.assetType !== "native") {
        await this.recordInvoiceEvent(vaultId, invoiceId, op, "WRONG_ASSET");
        ignoredReasons.push(`op:${op.operationId}:WRONG_ASSET`);
        continue;
      }
      if (op.amountStroops < expectedStroops) {
        await this.recordInvoiceEvent(vaultId, invoiceId, op, "PARTIAL");
        ignoredReasons.push(`op:${op.operationId}:PARTIAL`);
        continue;
      }
      if (op.amountStroops > expectedStroops) {
        await this.recordInvoiceEvent(vaultId, invoiceId, op, "OVERPAID");
        ignoredReasons.push(`op:${op.operationId}:OVERPAID`);
        continue;
      }

      // Exact unique match! Record event + mark invoice PAID + credit project idempotently.
      const now = new Date().toISOString();
      const explorerUrl = stellarExplorerTxUrl(op.txHash);
      await this.recordInvoiceEvent(vaultId, invoiceId, op, "MATCHED");
      const upd = await this.database.db
        .prepare(
          `UPDATE project_invoices
           SET status = 'PAID', matched_tx_hash = ?, matched_operation_id = ?, matched_at = ?,
               explorer_url = ?, notification_sent = 1, updated_at = ?
           WHERE vault_id = ? AND id = ? AND status = 'OPEN'`
        )
        .run(op.txHash, op.operationId, now, explorerUrl, now, vaultId, invoiceId);

      if (upd.changes === 1) {
        await this.projects.recordAllocation(vaultId, project.id, {
          kind: "INCOME_ALLOCATION",
          amountXlm: formatStroopsToXlm(expectedStroops).replace(/,/g, ""),
          note: `Matched Stellar Testnet invoice ${current.reference} (op ${op.operationId})`,
          idempotencyKey: `inv-op:STELLAR_TESTNET:${op.operationId}`,
        });
      }

      const updatedRow = await this.database.db
        .prepare("SELECT * FROM project_invoices WHERE vault_id = ? AND id = ?")
        .get(vaultId, invoiceId);
      const updated = this.mapInvoice(updatedRow!, project.name);
      return {
        invoice: updated,
        matched: true,
        deduplicated: false,
        notification: `Received ${updated.amountXlm} XLM for ${project.name} (ref ${updated.reference}).`,
        ignoredReasons,
      };
    }

    return {
      invoice: current,
      matched: false,
      deduplicated: false,
      notification: null,
      ignoredReasons,
    };
  }

  private async recordInvoiceEvent(
    vaultId: string,
    invoiceId: string,
    op: HorizonIncomingPayment,
    status: string
  ): Promise<void> {
    await this.database.db
      .prepare(
        `INSERT OR IGNORE INTO project_invoice_events
         (network, operation_id, vault_id, invoice_id, tx_hash, status, amount_stroops, memo, created_at)
         VALUES ('STELLAR_TESTNET', ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        op.operationId,
        vaultId,
        invoiceId,
        op.txHash,
        status,
        op.amountStroops.toString(),
        op.memo ?? null,
        new Date().toISOString()
      );
  }
}
