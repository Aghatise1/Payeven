import type {
  BobPreferenceRecord,
  PayoutDraft,
  PayoutDraftRecipient,
  ProjectAllocationEntry,
  ProjectAllocationKind,
  ProjectCollaborator,
  ProjectRecord,
} from "@payfair/shared";
import type { PayFairDatabase } from "../db/database.js";
import {
  DEFAULT_BASE_FEE_STROOPS,
  INTERNAL_ACCOUNTING_DISCLOSURE,
  assertSupportedSettlementAsset,
  computeDraftApprovalHash,
  computeWalletSpendable,
  evaluatePayoutDraft,
  formatStroopsToXlm,
  parseStroopsString,
  parseXlmToStroops,
  validateStellarRecipientAddress,
  type DraftRecipientInput,
} from "./stellarFinanceEngine.js";

export class ProjectFinanceNotFoundError extends Error {
  readonly statusCode = 404;
  constructor(message: string) {
    super(message);
    this.name = "ProjectFinanceNotFoundError";
  }
}

export class ProjectFinanceConflictError extends Error {
  readonly statusCode = 409;
  constructor(message: string) {
    super(message);
    this.name = "ProjectFinanceConflictError";
  }
}

export interface WalletBalanceSnapshotInput {
  totalStroops: bigint;
  subentryCount?: number;
  numSponsoring?: number;
  numSponsored?: number;
  sellingLiabilitiesStroops?: bigint;
  baseReserveStroops?: bigint;
}

export type WalletBalanceProvider = (
  vaultId: string
) => Promise<WalletBalanceSnapshotInput | null>;

export interface PendingProjectRequest {
  addressPayments?: import("./bobStellarRequests.js").AddressPayment[];
  destination?: string;
  kind: "direct_address" | "address_draft" | "split_preview" | "payout_draft" | "savings_draft" | "hypothetical_impact" | "remaining_query";
  recipients?: Array<{ name: string; amountRaw: string; assetRaw: string }>;
  split?: import("./bobSplit.js").SplitPlan;
  shareOffer?: "asked" | "closed";
  percentRaw?: string;
  amountRaw?: string;
  assetRaw?: string;
  originalMessage: string;
  candidateProjectIds: string[];
  createdAt: string;
  expiresAt: string;
}

export interface ThreadProjectContext {
  activeProjectId: string | null;
  activeDraftId: string | null;
  lastMarketAsset: string | null;
  pendingPreference: { key: string; value: string; projectId: string | null } | null;
  pendingRequest: PendingProjectRequest | null;
}

const SECRET_PATTERNS = [
  /\bS[A-Z2-7]{55}\b/,
  /\b0x[0-9a-fA-F]{64}\b/,
  /\b(?:sk|pk|rk|re)[_-][A-Za-z0-9_-]{12,}\b/i,
  /\b(?:seed phrase|mnemonic|private key|secret key|recovery phrase)\b/i,
];

function assertNoSecrets(text: string): void {
  if (SECRET_PATTERNS.some((re) => re.test(text))) {
    throw new Error("Secrets, private keys, or recovery phrases cannot be stored in conversational memory.");
  }
}

export class ProjectFinanceService {
  constructor(
    private readonly database: PayFairDatabase,
    private readonly walletBalanceProvider?: WalletBalanceProvider
  ) {}

  private mapProject(row: Record<string, unknown>): ProjectRecord {
    const allocated = parseStroopsString(String(row.allocated_stroops ?? "0"));
    const savings = parseStroopsString(String(row.savings_allocated_stroops ?? "0"));
    const committed = parseStroopsString(String(row.committed_stroops ?? "0"));
    const available = allocated - savings - committed;
    return {
      id: String(row.id),
      vaultId: String(row.vault_id),
      name: String(row.name),
      clientName: row.client_name ? String(row.client_name) : null,
      notes: row.notes ? String(row.notes) : null,
      allocatedStroops: allocated.toString(),
      savingsAllocatedStroops: savings.toString(),
      committedStroops: committed.toString(),
      availableStroops: (available > 0n ? available : 0n).toString(),
      allocatedXlm: formatStroopsToXlm(allocated),
      savingsAllocatedXlm: formatStroopsToXlm(savings),
      committedXlm: formatStroopsToXlm(committed),
      availableXlm: formatStroopsToXlm(available > 0n ? available : 0n),
      accountingDisclosure: INTERNAL_ACCOUNTING_DISCLOSURE,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  private mapCollaborator(row: Record<string, unknown>): ProjectCollaborator {
    const verifiedAt = row.verified_at && String(row.verified_at).trim() ? String(row.verified_at).trim() : null;
    // Never treat a legacy row with verified = 1 and verified_at = NULL as confirmed.
    const verified = Boolean(Number(row.verified)) && verifiedAt !== null;
    return {
      id: String(row.id),
      vaultId: String(row.vault_id),
      projectId: String(row.project_id),
      name: String(row.name),
      role: row.role ? String(row.role) : null,
      stellarAddress: String(row.stellar_address),
      verified,
      verifiedAt,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  // Reuse the vault-scoped review, authorisation and receipt tables without
  // booking fictitious project income. Only the server can assign this ID.
  async directTransferGroup(vaultId: string) {
    const id = "direct_" + vaultId;
    const now = new Date().toISOString();
    await this.database.db.prepare(
      "INSERT INTO projects (id,vault_id,name,created_at,updated_at) VALUES (?,?,'Direct transfers',?,?) ON CONFLICT(id) DO NOTHING"
    ).run(id,vaultId,now,now);
    return id;
  }

  async createProject(
    vaultId: string,
    input: { name: string; clientName?: string | null; notes?: string | null }
  ): Promise<ProjectRecord> {
    const name = input.name.trim();
    if (!name || name.length > 80) throw new Error("Enter a project name between 1 and 80 characters.");
    if (name.toLowerCase() === "direct transfers") throw Error("Choose a different project name. Direct transfers is reserved for wallet payments.");
    const existing = await this.findProjectByName(vaultId, name);
    if (existing) return existing;

    const id = this.database.generateId("proj");
    const now = new Date().toISOString();
    await this.database.db
      .prepare(
        `INSERT INTO projects (id, vault_id, name, client_name, notes, allocated_stroops, savings_allocated_stroops, committed_stroops, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, '0', '0', '0', ?, ?)`
      )
      .run(id, vaultId, name, input.clientName?.trim() || null, input.notes?.trim() || null, now, now);
    return (await this.getProject(vaultId, id))!;
  }

  async listProjects(vaultId: string): Promise<ProjectRecord[]> {
    const rows = await this.database.db
      .prepare("SELECT * FROM projects WHERE vault_id = ? ORDER BY updated_at DESC")
      .all(vaultId);
    return rows.map((r) => this.mapProject(r));
  }

  async getProject(vaultId: string, projectId: string): Promise<ProjectRecord | null> {
    const row = await this.database.db
      .prepare("SELECT * FROM projects WHERE vault_id = ? AND id = ?")
      .get(vaultId, projectId);
    return row ? this.mapProject(row) : null;
  }

  async findProjectByName(vaultId: string, name: string): Promise<ProjectRecord | null> {
    const target = name.trim().toLowerCase();
    const all = await this.listProjects(vaultId);
    return all.find((p) => p.name.toLowerCase() === target) ?? null;
  }

  /**
   * Adds a project collaborator. Validates Stellar Ed25519 address format only;
   * new recipients are NEVER marked verified until explicitly confirmed by the user.
   */
  async addCollaborator(
    vaultId: string,
    projectId: string,
    input: { name: string; role?: string | null; stellarAddress: string }
  ): Promise<ProjectCollaborator> {
    const project = await this.getProject(vaultId, projectId);
    if (!project) throw new ProjectFinanceNotFoundError("Project not found for this account.");
    const name = input.name.trim();
    if (!name || name.length > 60) throw new Error("Enter a collaborator name between 1 and 60 characters.");
    const address = validateStellarRecipientAddress(input.stellarAddress);
    const now = new Date().toISOString();
    const id = this.database.generateId("col");
    await this.database.db
      .prepare(
        `INSERT INTO project_collaborators (id, vault_id, project_id, name, role, stellar_address, verified, verified_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, NULL, ?, ?)`
      )
      .run(id, vaultId, projectId, name, input.role?.trim() || null, address, now, now);
    const row = await this.database.db
      .prepare("SELECT * FROM project_collaborators WHERE vault_id = ? AND id = ?")
      .get(vaultId, id);
    return this.mapCollaborator(row!);
  }

  /**
   * Explicitly confirms user-verified ownership of a collaborator's Stellar destination address.
   */
  async confirmCollaborator(
    vaultId: string,
    projectId: string,
    collaboratorId: string,
    confirmedStellarAddress: string
  ): Promise<ProjectCollaborator> {
    const row = await this.database.db
      .prepare("SELECT * FROM project_collaborators WHERE vault_id = ? AND project_id = ? AND id = ?")
      .get(vaultId, projectId, collaboratorId);
    if (!row) throw new ProjectFinanceNotFoundError("Collaborator not found for this project.");
    const expected = validateStellarRecipientAddress(confirmedStellarAddress);
    if (String(row.stellar_address) !== expected) {
      throw new ProjectFinanceConflictError(
        "Confirmed Stellar address does not match the saved collaborator address."
      );
    }
    const now = new Date().toISOString();
    const confirmation = await this.database.db
      .prepare(
        `UPDATE project_collaborators
         SET verified = 1, verified_at = ?, updated_at = ?
         WHERE vault_id = ? AND project_id = ? AND id = ? AND stellar_address = ?`
      )
      .run(now, now, vaultId, projectId, collaboratorId, expected);
    if (confirmation.changes !== 1) throw new ProjectFinanceConflictError("Address changed. Check the recipient again.");
    const updated = await this.database.db
      .prepare("SELECT * FROM project_collaborators WHERE vault_id = ? AND id = ?")
      .get(vaultId, collaboratorId);
    return this.mapCollaborator(updated!);
  }

  /**
   * Updates a collaborator's Stellar destination address.
   * Always clears prior confirmation (verified = 0, verified_at = NULL) and invalidates
   * any non-cancelled payout draft approvals referencing this collaborator.
   */
  async updateCollaboratorAddress(
    vaultId: string,
    projectId: string,
    collaboratorId: string,
    newStellarAddress: string
  ): Promise<{ collaborator: ProjectCollaborator; invalidatedDraftIds: string[] }> {
    const validatedAddress = validateStellarRecipientAddress(newStellarAddress);
    const now = new Date().toISOString();
    const invalidatedDraftIds: string[] = [];

    await this.database.db.transaction(async () => {
      const row = await this.database.db
        .prepare("SELECT * FROM project_collaborators WHERE vault_id = ? AND project_id = ? AND id = ?")
        .get(vaultId, projectId, collaboratorId);
      if (!row) throw new ProjectFinanceNotFoundError("Collaborator not found for this project.");

      const addressChanged = String(row.stellar_address) !== validatedAddress;
      if (!addressChanged) {
        return;
      }

      await this.database.db
        .prepare(
          `UPDATE project_collaborators
           SET stellar_address = ?, verified = 0, verified_at = NULL, updated_at = ?
           WHERE vault_id = ? AND project_id = ? AND id = ?`
        )
        .run(validatedAddress, now, vaultId, projectId, collaboratorId);

      const affectedDrafts = await this.database.db
        .prepare(
          `SELECT DISTINCT d.id
           FROM payout_drafts d
           JOIN payout_draft_recipients r ON r.draft_id = d.id
           WHERE d.vault_id = ? AND d.project_id = ? AND r.collaborator_id = ? AND d.status != 'CANCELLED'`
        )
        .all(vaultId, projectId, collaboratorId);

      for (const draftRow of affectedDrafts) {
        const draftId = String(draftRow.id);
        const res = await this.database.db
          .prepare(
            `UPDATE payout_drafts
             SET status = 'DRAFT', version = version + 1,
                 approval_hash = NULL, approved_version = NULL, approved_at = NULL, updated_at = ?
             WHERE vault_id = ? AND id = ? AND status != 'CANCELLED'`
          )
          .run(now, vaultId, draftId);
        if (res.changes === 1) {
          invalidatedDraftIds.push(draftId);
        }
      }
    });

    const updated = await this.database.db
      .prepare("SELECT * FROM project_collaborators WHERE vault_id = ? AND id = ?")
      .get(vaultId, collaboratorId);
    return {
      collaborator: this.mapCollaborator(updated!),
      invalidatedDraftIds,
    };
  }

  async listCollaborators(vaultId: string, projectId: string): Promise<ProjectCollaborator[]> {
    const project = await this.getProject(vaultId, projectId);
    if (!project) throw new ProjectFinanceNotFoundError("Project not found for this account.");
    const rows = await this.database.db
      .prepare("SELECT * FROM project_collaborators WHERE vault_id = ? AND project_id = ? ORDER BY name ASC")
      .all(vaultId, projectId);
    return rows.map((r) => this.mapCollaborator(r));
  }

  async resolveCollaboratorsByNames(
    vaultId: string,
    projectId: string,
    names: string[]
  ): Promise<{ resolved: ProjectCollaborator[]; unknown: string[]; ambiguous: string[] }> {
    const all = await this.listCollaborators(vaultId, projectId);
    const resolved: ProjectCollaborator[] = [];
    const unknown: string[] = [];
    const ambiguous: string[] = [];

    for (const rawName of names) {
      const needle = rawName.trim().toLowerCase();
      if (!needle) continue;
      const exact = all.filter((c) => c.name.toLowerCase() === needle);
      const partial = exact.length
        ? exact
        : all.filter((c) => c.name.toLowerCase().startsWith(needle + " ") || c.name.toLowerCase() === needle);
      if (partial.length === 0) {
        unknown.push(rawName.trim());
      } else if (partial.length > 1) {
        ambiguous.push(rawName.trim());
      } else {
        resolved.push(partial[0]);
      }
    }
    return { resolved, unknown, ambiguous };
  }

  /**
   * Records an internal project allocation or an unexecuted savings draft.
   * SAVINGS_DRAFT never mutates project balances or records an executed transfer.
   */
  async recordAllocation(
    vaultId: string,
    projectId: string,
    input: {
      kind: ProjectAllocationKind;
      amountXlm: string;
      note?: string;
      idempotencyKey?: string;
    }
  ): Promise<{ project: ProjectRecord; allocation: ProjectAllocationEntry; deduplicated: boolean }> {
    if (projectId === "direct_" + vaultId) throw Error("Direct transfers use the connected wallet, without project allocations.");
    const stroops = parseXlmToStroops(input.amountXlm);
    return this.database.db.transaction(async () => {
      const project = await this.getProject(vaultId, projectId);
      if (!project) throw new ProjectFinanceNotFoundError("Project not found for this account.");

      if (input.idempotencyKey) {
        const existing = await this.database.db
          .prepare("SELECT * FROM project_allocations WHERE vault_id = ? AND idempotency_key = ?")
          .get(vaultId, input.idempotencyKey);
        if (existing) {
          return {
            project,
            allocation: this.mapAllocation(existing),
            deduplicated: true,
          };
        }
      }

      let allocated = parseStroopsString(project.allocatedStroops);
      let savings = parseStroopsString(project.savingsAllocatedStroops);
      let committed = parseStroopsString(project.committedStroops);
      const status = input.kind === "SAVINGS_DRAFT" ? "DRAFT_UNEXECUTED" : "RECORDED";

      if (input.kind === "INCOME_ALLOCATION") {
        allocated += stroops;
      } else if (input.kind === "SAVINGS_RESERVE") {
        if (allocated - savings - committed < stroops) {
          throw new ProjectFinanceConflictError("Insufficient available project allocation for this savings reserve.");
        }
        savings += stroops;
      } else if (input.kind === "PAYOUT_DEDUCTION") {
        if (allocated - savings - committed < stroops) {
          throw new ProjectFinanceConflictError("Insufficient available project allocation for this payout deduction.");
        }
        committed += stroops;
      }
      // SAVINGS_DRAFT intentionally leaves allocated/savings/committed untouched!

      const id = this.database.generateId("alloc");
      const now = new Date().toISOString();
      await this.database.db
        .prepare(
          `INSERT INTO project_allocations (id, vault_id, project_id, kind, amount_stroops, status, note, idempotency_key, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          vaultId,
          projectId,
          input.kind,
          stroops.toString(),
          status,
          (input.note || input.kind).trim().slice(0, 240),
          input.idempotencyKey || null,
          now
        );

      if (status === "RECORDED") {
        await this.database.db
          .prepare(
            `UPDATE projects SET allocated_stroops = ?, savings_allocated_stroops = ?, committed_stroops = ?, updated_at = ?
             WHERE vault_id = ? AND id = ?`
          )
          .run(allocated.toString(), savings.toString(), committed.toString(), now, vaultId, projectId);
      }

      const updated = (await this.getProject(vaultId, projectId))!;
      const row = await this.database.db
        .prepare("SELECT * FROM project_allocations WHERE id = ?")
        .get(id);
      return { project: updated, allocation: this.mapAllocation(row!), deduplicated: false };
    });
  }

  private mapAllocation(row: Record<string, unknown>): ProjectAllocationEntry {
    const stroops = parseStroopsString(String(row.amount_stroops));
    return {
      id: String(row.id),
      vaultId: String(row.vault_id),
      projectId: String(row.project_id),
      kind: String(row.kind) as ProjectAllocationKind,
      amountStroops: stroops.toString(),
      amountXlm: formatStroopsToXlm(stroops),
      status: String(row.status) as "RECORDED" | "DRAFT_UNEXECUTED",
      note: String(row.note),
      createdAt: String(row.created_at),
    };
  }

  async listAllocations(vaultId: string, projectId: string): Promise<ProjectAllocationEntry[]> {
    const project = await this.getProject(vaultId, projectId);
    if (!project) throw new ProjectFinanceNotFoundError("Project not found for this account.");
    const rows = await this.database.db
      .prepare("SELECT * FROM project_allocations WHERE vault_id = ? AND project_id = ? ORDER BY created_at DESC")
      .all(vaultId, projectId);
    return rows.map((r) => this.mapAllocation(r));
  }

  /**
   * Computes total XLM (amounts + estimated fees) reserved by OTHER approved-for-signing drafts,
   * excluding the specified draftId so a draft never double-counts itself.
   */
  async getOtherApprovedReservationsStroops(
    vaultId: string,
    options?: { projectId?: string; excludeDraftId?: string }
  ): Promise<bigint> {
    const rows = options?.projectId
      ? await this.database.db
          .prepare(
            "SELECT id, estimated_fee_stroops FROM payout_drafts WHERE vault_id = ? AND project_id = ? AND status = 'APPROVED_FOR_SIGNING' AND NOT EXISTS (SELECT 1 FROM payout_attempts a WHERE a.draft_id = payout_drafts.id AND a.status = 'CONFIRMED')"
          )
          .all(vaultId, options.projectId)
      : await this.database.db
          .prepare(
            "SELECT id, estimated_fee_stroops FROM payout_drafts WHERE vault_id = ? AND status = 'APPROVED_FOR_SIGNING' AND NOT EXISTS (SELECT 1 FROM payout_attempts a WHERE a.draft_id = payout_drafts.id AND a.status = 'CONFIRMED')"
          )
          .all(vaultId);

    let reserved = 0n;
    for (const row of rows) {
      const id = String(row.id);
      if (options?.excludeDraftId && id === options.excludeDraftId) continue;
      reserved += parseStroopsString(String(row.estimated_fee_stroops ?? "0"));
      const recRows = await this.database.db
        .prepare("SELECT amount_stroops FROM payout_draft_recipients WHERE draft_id = ?")
        .all(id);
      for (const r of recRows) {
        reserved += parseStroopsString(String(r.amount_stroops ?? "0"));
      }
    }
    return reserved;
  }

  async getProjectAvailableAfterReservations(
    vaultId: string,
    projectId: string,
    excludeDraftId?: string
  ): Promise<{ projectAvailableStroops: bigint; reservedByOtherDraftsStroops: bigint }> {
    const project = await this.getProject(vaultId, projectId);
    if (!project) throw new ProjectFinanceNotFoundError("Project not found for this account.");
    const reservedByOtherDraftsStroops = await this.getOtherApprovedReservationsStroops(vaultId, {
      projectId,
      excludeDraftId,
    });
    const base = parseStroopsString(project.availableStroops);
    const projectAvailableStroops = base > reservedByOtherDraftsStroops ? base - reservedByOtherDraftsStroops : 0n;
    return { projectAvailableStroops, reservedByOtherDraftsStroops };
  }

  async getTrustedWalletSpendable(
    vaultId: string,
    excludeDraftId?: string
  ): Promise<{ verified: boolean; spendableStroops: bigint | null; vaultReservedStroops: bigint }> {
    const vaultReservedStroops = await this.getOtherApprovedReservationsStroops(vaultId, { excludeDraftId });
    if (!this.walletBalanceProvider) {
      return { verified: false, spendableStroops: null, vaultReservedStroops };
    }
    let snapshot: WalletBalanceSnapshotInput | null = null;
    try {
      snapshot = await this.walletBalanceProvider(vaultId);
    } catch {
      snapshot = null;
    }
    if (!snapshot) {
      return { verified: false, spendableStroops: null, vaultReservedStroops };
    }
    const computed = computeWalletSpendable({
      totalStroops: snapshot.totalStroops,
      subentryCount: snapshot.subentryCount,
      numSponsoring: snapshot.numSponsoring,
      numSponsored: snapshot.numSponsored,
      sellingLiabilitiesStroops: snapshot.sellingLiabilitiesStroops,
      pendingReservationsStroops: vaultReservedStroops,
      baseReserveStroops: snapshot.baseReserveStroops,
    });
    return {
      verified: true,
      spendableStroops: parseStroopsString(computed.spendableStroops),
      vaultReservedStroops,
    };
  }

  // Only a single-recipient transfer can be resumed from a matching direct draft.
  async findDirectApproval(vaultId: string, address: string, amountStroops: string) {
    const row = await this.database.db.prepare(
      "SELECT d.id FROM payout_drafts d JOIN payout_draft_recipients r ON d.id = r.draft_id " +
      "WHERE d.vault_id = ? AND d.project_id = ? AND d.status = 'APPROVED_FOR_SIGNING' " +
      "AND r.stellar_address = ? AND r.amount_stroops = ? " +
      "AND (SELECT COUNT(*) FROM payout_draft_recipients x WHERE x.draft_id = d.id) = 1 " +
      "AND NOT EXISTS (SELECT 1 FROM payout_attempts a WHERE a.draft_id = d.id AND a.status = 'CONFIRMED') " +
      "ORDER BY d.created_at ASC LIMIT 1"
    ).get(vaultId, "direct_" + vaultId, address, amountStroops);
    return row ? String(row.id) : undefined;
  }

  private async hydrateDraft(vaultId: string, draftId: string): Promise<PayoutDraft | null> {
    const row = await this.database.db
      .prepare("SELECT * FROM payout_drafts WHERE vault_id = ? AND id = ?")
      .get(vaultId, draftId);
    if (!row) return null;
    const project = await this.getProject(vaultId, String(row.project_id));
    if (!project) return null;

    const collaborators = await this.listCollaborators(vaultId, project.id);
    const collaboratorById = new Map(collaborators.map((c) => [c.id, c]));

    const recRows = await this.database.db
      .prepare("SELECT * FROM payout_draft_recipients WHERE draft_id = ? ORDER BY position ASC")
      .all(draftId);

    const unverifiedRecipients: string[] = [];
    const recipients: PayoutDraftRecipient[] = recRows.map((r) => {
      const amt = parseStroopsString(String(r.amount_stroops));
      const collaboratorId = r.collaborator_id ? String(r.collaborator_id) : null;
      const addr = String(r.stellar_address);
      const col = collaboratorId ? collaboratorById.get(collaboratorId) : undefined;
      const verified = Boolean(col && col.verified && col.verifiedAt && col.stellarAddress === addr);
      if (!verified) unverifiedRecipients.push(String(r.name));
      return {
        id: String(r.id),
        draftId,
        collaboratorId,
        name: String(r.name),
        stellarAddress: addr,
        amountStroops: amt.toString(),
        amountXlm: formatStroopsToXlm(amt),
        verified,
      };
    });

    let { projectAvailableStroops, reservedByOtherDraftsStroops } =
      await this.getProjectAvailableAfterReservations(vaultId, project.id, draftId);

    const wallet = await this.getTrustedWalletSpendable(vaultId, draftId);
    const direct = project.id === "direct_" + vaultId;
    if (direct) {
      // Protect unspent project allocations, including savings. The wallet
      // snapshot already subtracts approved drafts, so count each only once.
      let protectedFunds = 0n;
      for (const other of await this.listProjects(vaultId)) {
        if (other.id === project.id) continue;
        const reserved = await this.getOtherApprovedReservationsStroops(vaultId, {projectId: other.id});
        const free = BigInt(other.allocatedStroops) - BigInt(other.committedStroops) - reserved;
        if (free > 0n) protectedFunds += free;
      }
      const available = (wallet.spendableStroops ?? 0n) - protectedFunds;
      projectAvailableStroops = available > 0n ? available : 0n;
    }
    const effectiveSpendableStroops =
      wallet.verified && wallet.spendableStroops !== null
        ? projectAvailableStroops < wallet.spendableStroops
          ? projectAvailableStroops
          : wallet.spendableStroops
        : projectAvailableStroops;

    const calc = recipients.length
      ? evaluatePayoutDraft({
          recipients: recipients.map((r) => ({
            collaboratorId: r.collaboratorId,
            name: r.name,
            stellarAddress: r.stellarAddress,
            amountStroops: parseStroopsString(r.amountStroops),
          })),
          spendableStroops: effectiveSpendableStroops,
          baseFeePerOpStroops: DEFAULT_BASE_FEE_STROOPS,
        })
      : {
          totalStroops: 0n,
          estimatedFeeStroops: 0n,
          totalWithFeeStroops: 0n,
          spendableStroops: effectiveSpendableStroops,
          remainingAfterStroops: effectiveSpendableStroops,
          shortfallStroops: 0n,
        };

    const status = String(row.status) as PayoutDraft["status"];
    const duplicate = direct && status === "DRAFT" && recipients.length === 1 &&
      await this.findDirectApproval(vaultId, recipients[0].stellarAddress, recipients[0].amountStroops);
    let approvalBlockedReason: string | null = null;
    if (status === "CANCELLED") {
      approvalBlockedReason = "This payout draft has been cancelled.";
    } else if (status === "APPROVED_FOR_SIGNING") {
      approvalBlockedReason = `Version ${row.approved_version ?? row.version} is already approved.`;
    } else if (duplicate) {
      approvalBlockedReason = "An identical transfer is already approved. Open the original to check its status and avoid paying twice.";
    } else if (unverifiedRecipients.length > 0) {
      approvalBlockedReason = `Confirm recipient Stellar address ownership before approval: ${unverifiedRecipients.join(", ")}.`;
    } else if (!wallet.verified) {
      approvalBlockedReason = direct ? "Wallet unavailable. Reconnect your Stellar Testnet wallet before approval." :
        "Live Stellar Testnet wallet balance is unavailable. Shown availability is a project-allocation estimate only; approval is blocked until wallet availability is verified.";
    } else if (calc.shortfallStroops > 0n) {
      approvalBlockedReason = `Insufficient spendable balance: short by ${formatStroopsToXlm(calc.shortfallStroops)} XLM (including network fee).`;
    }

    return {
      id: draftId,
      vaultId,
      projectId: project.id,
      projectName: project.name,
      threadId: row.thread_id ? String(row.thread_id) : null,
      version: Number(row.version),
      status,
      asset: "XLM",
      recipients,
      totalStroops: calc.totalStroops.toString(),
      totalXlm: formatStroopsToXlm(calc.totalStroops),
      estimatedFeeStroops: calc.estimatedFeeStroops.toString(),
      estimatedFeeXlm: formatStroopsToXlm(calc.estimatedFeeStroops),
      totalWithFeeStroops: calc.totalWithFeeStroops.toString(),
      totalWithFeeXlm: formatStroopsToXlm(calc.totalWithFeeStroops),
      projectAvailableStroops: projectAvailableStroops.toString(),
      projectAvailableXlm: formatStroopsToXlm(projectAvailableStroops),
      walletBalanceVerified: wallet.verified,
      walletSpendableStroops: wallet.spendableStroops !== null ? wallet.spendableStroops.toString() : null,
      walletSpendableXlm: wallet.spendableStroops !== null ? formatStroopsToXlm(wallet.spendableStroops) : null,
      reservedByOtherDraftsStroops: reservedByOtherDraftsStroops.toString(),
      reservedByOtherDraftsXlm: formatStroopsToXlm(reservedByOtherDraftsStroops),
      spendableStroops: calc.spendableStroops.toString(),
      spendableXlm: formatStroopsToXlm(calc.spendableStroops),
      remainingAfterStroops: calc.remainingAfterStroops.toString(),
      remainingAfterXlm: formatStroopsToXlm(calc.remainingAfterStroops),
      shortfallStroops: calc.shortfallStroops.toString(),
      shortfallXlm: formatStroopsToXlm(calc.shortfallStroops),
      unverifiedRecipients,
      canApprove: approvalBlockedReason === null,
      approvalBlockedReason,
      ...(duplicate ? {matchingApprovalId: duplicate} : {}),
      approvalHash: row.approval_hash ? String(row.approval_hash) : null,
      approvedVersion: row.approved_version !== null && row.approved_version !== undefined ? Number(row.approved_version) : null,
      approvedAt: row.approved_at ? String(row.approved_at) : null,
      accountingDisclosure: direct ? "Stellar Testnet only. Available XLM excludes wallet reserves, pending payouts and unspent project budgets." : INTERNAL_ACCOUNTING_DISCLOSURE,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  async createAddressDraft(vaultId: string, projectId: string, threadId: string,
    payments: import("./bobStellarRequests.js").AddressPayment[]) {
    const owner = await this.database.db.prepare("SELECT stellar_public_key FROM vaults WHERE id = ?").get(vaultId);
    const crew = await this.listCollaborators(vaultId, projectId);
    const recipients = payments.map(({stellarAddress, amountXlm}) => {
      if (owner?.stellar_public_key === stellarAddress) throw new Error("A recipient matches your own wallet. Check the destination.");
      const matches = crew.filter(c => c.stellarAddress === stellarAddress);
      if (matches.length > 1) throw new Error("More than one crew member uses that address. Check Projects first.");
      const member = matches[0];
      return {
        stellarAddress, amountXlm, collaboratorId: member?.id ?? null,
        name: member?.name ?? "Wallet " + stellarAddress.slice(0, 8) + "…" + stellarAddress.slice(-6),
      };
    });
    return this.createPayoutDraft(vaultId, {projectId, threadId, recipients}, true);
  }

  async createPayoutDraft(
    vaultId: string,
    input: {
      projectId: string;
      threadId?: string | null;
      asset?: string;
      recipients: Array<{ collaboratorId?: string | null; name: string; stellarAddress: string; amountXlm: string }>;
    },
    registerMissingAddresses = false
  ): Promise<PayoutDraft> {
    assertSupportedSettlementAsset(input.asset ?? "XLM");
    const project = await this.getProject(vaultId, input.projectId);
    if (!project) throw new ProjectFinanceNotFoundError("Project not found for this account.");

    const parsedRecipients: DraftRecipientInput[] = input.recipients.map((r) => ({
      collaboratorId: r.collaboratorId ?? null,
      name: r.name.trim(),
      stellarAddress: validateStellarRecipientAddress(r.stellarAddress),
      amountStroops: parseXlmToStroops(r.amountXlm),
    }));

    const { projectAvailableStroops } = await this.getProjectAvailableAfterReservations(vaultId, project.id);
    const calc = evaluatePayoutDraft({ recipients: parsedRecipients, spendableStroops: projectAvailableStroops });

    const draftId = this.database.generateId("draft");
    const now = new Date().toISOString();

    await this.database.db.transaction(async () => {
      await this.database.db
        .prepare(
          `INSERT INTO payout_drafts
           (id, vault_id, project_id, thread_id, version, status, asset, estimated_fee_stroops, spendable_override_stroops, approval_hash, approved_version, approved_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, 1, 'DRAFT', 'XLM', ?, NULL, NULL, NULL, NULL, ?, ?)`
        )
        .run(
          draftId,
          vaultId,
          project.id,
          input.threadId ?? null,
          calc.estimatedFeeStroops.toString(),
          now,
          now
        );

      for (let i = 0; i < parsedRecipients.length; i++) {
        const r = parsedRecipients[i];
        // New addresses and their draft commit together. Only the owner can confirm them.
        if (registerMissingAddresses && !r.collaboratorId) {
          const member = await this.addCollaborator(vaultId, project.id, { name: r.name, stellarAddress: r.stellarAddress });
          r.collaboratorId = member.id;
        }
        await this.database.db
          .prepare(
            `INSERT INTO payout_draft_recipients (id, draft_id, collaborator_id, name, stellar_address, amount_stroops, position)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .run(this.database.generateId("drec"), draftId, r.collaboratorId ?? null, r.name, r.stellarAddress, r.amountStroops.toString(), i);
      }
    });

    return (await this.hydrateDraft(vaultId, draftId))!;
  }

  /**
   * Updates draft recipients using atomic version-checked SQL.
   * Mandatory expectedVersion prevents stale overwrites, increments version, and invalidates prior approval.
   */
  async updatePayoutDraft(
    vaultId: string,
    draftId: string,
    input: {
      expectedVersion: number;
      recipients: Array<{ collaboratorId?: string | null; name: string; stellarAddress: string; amountXlm: string }>;
    }
  ): Promise<PayoutDraft> {
    if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) {
      throw new Error("expectedVersion is required to update a payout draft.");
    }

    const parsedRecipients: DraftRecipientInput[] = input.recipients.map((r) => ({
      collaboratorId: r.collaboratorId ?? null,
      name: r.name.trim(),
      stellarAddress: validateStellarRecipientAddress(r.stellarAddress),
      amountStroops: parseXlmToStroops(r.amountXlm),
    }));

    // Validate recipient constraints before opening write lock
    const calc = evaluatePayoutDraft({ recipients: parsedRecipients, spendableStroops: 0n });
    const now = new Date().toISOString();

    await this.database.db.transaction(async () => {
      const row = await this.database.db
        .prepare("SELECT version, status FROM payout_drafts WHERE vault_id = ? AND id = ?")
        .get(vaultId, draftId);
      if (!row) throw new ProjectFinanceNotFoundError("Payout draft not found for this account.");
      if (String(row.status) === "CANCELLED") {
        throw new ProjectFinanceConflictError("Cannot edit a cancelled payout draft.");
      }

      const updateResult = await this.database.db
        .prepare(
          `UPDATE payout_drafts
           SET version = version + 1, status = 'DRAFT', estimated_fee_stroops = ?,
               approval_hash = NULL, approved_version = NULL, approved_at = NULL, updated_at = ?
           WHERE vault_id = ? AND id = ? AND version = ? AND status != 'CANCELLED'`
        )
        .run(calc.estimatedFeeStroops.toString(), now, vaultId, draftId, input.expectedVersion);

      if (updateResult.changes !== 1) {
        throw new ProjectFinanceConflictError(
          `Draft was modified concurrently or is stale (expected v${input.expectedVersion}, current v${row.version}). Review the latest version before editing.`
        );
      }

      await this.database.db.prepare("DELETE FROM payout_draft_recipients WHERE draft_id = ?").run(draftId);
      for (let i = 0; i < parsedRecipients.length; i++) {
        const r = parsedRecipients[i];
        await this.database.db
          .prepare(
            `INSERT INTO payout_draft_recipients (id, draft_id, collaborator_id, name, stellar_address, amount_stroops, position)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .run(this.database.generateId("drec"), draftId, r.collaboratorId ?? null, r.name, r.stellarAddress, r.amountStroops.toString(), i);
      }
    });

    return (await this.hydrateDraft(vaultId, draftId))!;
  }

  /**
   * Records local review approval bound to exact draft version + recipients + fee.
   * Requires mandatory expectedVersion, verified recipients, verified server-side wallet availability,
   * sufficient project allocation and wallet balance (minus concurrent reservations), and atomic SQL state transition.
   * Phase 2A.1 does NOT broadcast to Stellar Testnet.
   */
  async approvePayoutDraft(vaultId: string, draftId: string, expectedVersion: number): Promise<PayoutDraft> {
    if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
      throw new Error("expectedVersion is required to approve a payout draft.");
    }

    await this.database.db.transaction(async () => {
      const existing = await this.hydrateDraft(vaultId, draftId);
      if (!existing) throw new ProjectFinanceNotFoundError("Payout draft not found for this account.");
      if (existing.status === "CANCELLED") {
        throw new ProjectFinanceConflictError("Cannot approve a cancelled payout draft.");
      }
      if (existing.status === "APPROVED_FOR_SIGNING") {
        throw new ProjectFinanceConflictError(
          `This payout draft is already approved (v${existing.approvedVersion ?? existing.version}). Duplicate approval rejected.`
        );
      }
      if (existing.version !== expectedVersion) {
        throw new ProjectFinanceConflictError(
          `This draft was edited after review (expected v${expectedVersion}, current v${existing.version}). Review the latest version before approving.`
        );
      }
      if (existing.unverifiedRecipients.length > 0) {
        throw new ProjectFinanceConflictError(
          `Unverified or mismatched recipient address: ${existing.unverifiedRecipients.join(", ")}. Confirm each recipient destination before approving.`
        );
      }
      if (!existing.walletBalanceVerified) {
        throw new ProjectFinanceConflictError(
          "Live Stellar Testnet wallet balance is unavailable. Shown availability is a project-allocation estimate only; approval is blocked until wallet availability is verified."
        );
      }
      if (parseStroopsString(existing.shortfallStroops) > 0n) {
        throw new ProjectFinanceConflictError(
          `Insufficient spendable balance: short by ${existing.shortfallXlm} XLM (including network fee).`
        );
      }

      if (!existing.canApprove) throw new ProjectFinanceConflictError(existing.approvalBlockedReason ?? "Review the latest draft.");
      const approvalHash = computeDraftApprovalHash({
        vaultId,
        projectId: existing.projectId,
        draftId,
        version: existing.version,
        asset: "XLM",
        estimatedFeeStroops: parseStroopsString(existing.estimatedFeeStroops),
        recipients: existing.recipients.map((r) => ({
          name: r.name,
          stellarAddress: r.stellarAddress,
          amountStroops: parseStroopsString(r.amountStroops),
        })),
      });

      const now = new Date().toISOString();
      const updateResult = await this.database.db
        .prepare(
          `UPDATE payout_drafts
           SET status = 'APPROVED_FOR_SIGNING', approval_hash = ?, approved_version = ?, approved_at = ?, updated_at = ?
           WHERE vault_id = ? AND id = ? AND version = ? AND status = 'DRAFT'`
        )
        .run(approvalHash, existing.version, now, now, vaultId, draftId, expectedVersion);

      if (updateResult.changes !== 1) {
        throw new ProjectFinanceConflictError(
          "Concurrent approval or modification detected. Refresh and verify the draft status."
        );
      }
    });

    return (await this.hydrateDraft(vaultId, draftId))!;
  }

  async cancelPayoutDraft(vaultId: string, draftId: string): Promise<PayoutDraft> {
    const existing = await this.hydrateDraft(vaultId, draftId);
    if (!existing) throw new ProjectFinanceNotFoundError("Payout draft not found for this account.");
    const now = new Date().toISOString();
    await this.database.db
      .prepare(
        `UPDATE payout_drafts
         SET status = 'CANCELLED', approval_hash = NULL, approved_version = NULL, approved_at = NULL, updated_at = ?
         WHERE vault_id = ? AND id = ?`
      )
      .run(now, vaultId, draftId);
    return (await this.hydrateDraft(vaultId, draftId))!;
  }

  async getPayoutDraft(vaultId: string, draftId: string): Promise<PayoutDraft | null> {
    return this.hydrateDraft(vaultId, draftId);
  }

  async listPayoutDrafts(vaultId: string, projectId?: string): Promise<PayoutDraft[]> {
    const rows = projectId
      ? await this.database.db
          .prepare("SELECT id FROM payout_drafts WHERE vault_id = ? AND project_id = ? ORDER BY updated_at DESC")
          .all(vaultId, projectId)
      : await this.database.db
          .prepare("SELECT id FROM payout_drafts WHERE vault_id = ? ORDER BY updated_at DESC")
          .all(vaultId);
    const out: PayoutDraft[] = [];
    for (const r of rows) {
      const hydrated = await this.hydrateDraft(vaultId, String(r.id));
      if (hydrated) out.push(hydrated);
    }
    return out;
  }

  // --- Scoped Conversational Context & Ordinary/Sensitive Preference Memory ---

  async getThreadContext(vaultId: string, threadId: string): Promise<ThreadProjectContext> {
    const row = await this.database.db
      .prepare("SELECT * FROM project_chat_context WHERE vault_id = ? AND thread_id = ?")
      .get(vaultId, threadId);
    if (!row) {
      return {
        activeProjectId: null,
        activeDraftId: null,
        lastMarketAsset: null,
        pendingPreference: null,
        pendingRequest: null,
      };
    }
    let pendingPreference: ThreadProjectContext["pendingPreference"] = null;
    if (row.pending_preference_json) {
      try {
        pendingPreference = JSON.parse(String(row.pending_preference_json));
      } catch {
        pendingPreference = null;
      }
    }
    let pendingRequest: PendingProjectRequest | null = null;
    if (row.pending_request_json) {
      try {
        pendingRequest = JSON.parse(String(row.pending_request_json));
      } catch {
        pendingRequest = null;
      }
    }
    return {
      activeProjectId: row.active_project_id ? String(row.active_project_id) : null,
      activeDraftId: row.active_draft_id ? String(row.active_draft_id) : null,
      lastMarketAsset: row.last_market_asset ? String(row.last_market_asset) : null,
      pendingPreference,
      pendingRequest,
    };
  }

  async setThreadContext(
    vaultId: string,
    threadId: string,
    patch: Partial<ThreadProjectContext>,
    temporaryChat = false
  ): Promise<void> {
    if (temporaryChat || !threadId) return;
    const current = await this.getThreadContext(vaultId, threadId);
    const next: ThreadProjectContext = {
      activeProjectId: patch.activeProjectId !== undefined ? patch.activeProjectId : current.activeProjectId,
      activeDraftId: patch.activeDraftId !== undefined ? patch.activeDraftId : current.activeDraftId,
      lastMarketAsset: patch.lastMarketAsset !== undefined ? patch.lastMarketAsset : current.lastMarketAsset,
      pendingPreference: patch.pendingPreference !== undefined ? patch.pendingPreference : current.pendingPreference,
      pendingRequest: patch.pendingRequest !== undefined ? patch.pendingRequest : current.pendingRequest,
    };
    const now = new Date().toISOString();
    await this.database.db
      .prepare(
        `INSERT INTO project_chat_context (vault_id, thread_id, active_project_id, active_draft_id, last_market_asset, pending_preference_json, pending_request_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(vault_id, thread_id) DO UPDATE SET
           active_project_id = excluded.active_project_id,
           active_draft_id = excluded.active_draft_id,
           last_market_asset = excluded.last_market_asset,
           pending_preference_json = excluded.pending_preference_json,
           pending_request_json = excluded.pending_request_json,
           updated_at = excluded.updated_at`
      )
      .run(
        vaultId,
        threadId,
        next.activeProjectId,
        next.activeDraftId,
        next.lastMarketAsset,
        next.pendingPreference ? JSON.stringify(next.pendingPreference) : null,
        next.pendingRequest ? JSON.stringify(next.pendingRequest) : null,
        now
      );
  }

  async savePreference(
    vaultId: string,
    input: { key: string; value: string; sensitive?: boolean; confirmed?: boolean; projectId?: string | null; temporaryChat?: boolean }
  ): Promise<BobPreferenceRecord | null> {
    if (input.temporaryChat) return null;
    assertNoSecrets(input.key);
    assertNoSecrets(input.value);
    const key = input.key.trim().slice(0, 80);
    const value = input.value.trim().slice(0, 240);
    if (!key || !value) throw new Error("Preference key and value are required.");
    if (input.projectId) {
      const proj = await this.getProject(vaultId, input.projectId);
      if (!proj) throw new ProjectFinanceNotFoundError("Project not found for this account.");
    }
    const sensitive = Boolean(input.sensitive);
    const confirmed = sensitive ? Boolean(input.confirmed) : true;
    const now = new Date().toISOString();

    const existing = await this.database.db
      .prepare(
        "SELECT id FROM bob_preferences WHERE vault_id = ? AND pref_key = ? AND COALESCE(project_id, '') = ?"
      )
      .get(vaultId, key, input.projectId ?? "");

    if (existing) {
      await this.database.db
        .prepare("UPDATE bob_preferences SET pref_value = ?, sensitive = ?, confirmed = ?, updated_at = ? WHERE id = ?")
        .run(value, sensitive ? 1 : 0, confirmed ? 1 : 0, now, String(existing.id));
      const row = await this.database.db.prepare("SELECT * FROM bob_preferences WHERE id = ?").get(String(existing.id));
      return this.mapPreference(row!);
    }

    const id = this.database.generateId("pref");
    await this.database.db
      .prepare(
        `INSERT INTO bob_preferences (id, vault_id, project_id, pref_key, pref_value, sensitive, confirmed, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, vaultId, input.projectId ?? null, key, value, sensitive ? 1 : 0, confirmed ? 1 : 0, now, now);
    const row = await this.database.db.prepare("SELECT * FROM bob_preferences WHERE id = ?").get(id);
    return this.mapPreference(row!);
  }

  async listPreferences(vaultId: string, projectId?: string | null): Promise<BobPreferenceRecord[]> {
    const rows =
      projectId !== undefined
        ? await this.database.db
            .prepare("SELECT * FROM bob_preferences WHERE vault_id = ? AND (project_id IS NULL OR project_id = ?) ORDER BY updated_at DESC")
            .all(vaultId, projectId)
        : await this.database.db
            .prepare("SELECT * FROM bob_preferences WHERE vault_id = ? ORDER BY updated_at DESC")
            .all(vaultId);
    return rows.map((r) => this.mapPreference(r));
  }

  private mapPreference(row: Record<string, unknown>): BobPreferenceRecord {
    return {
      id: String(row.id),
      vaultId: String(row.vault_id),
      projectId: row.project_id ? String(row.project_id) : null,
      key: String(row.pref_key),
      value: String(row.pref_value),
      sensitive: Boolean(Number(row.sensitive)),
      confirmed: Boolean(Number(row.confirmed)),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }
}
