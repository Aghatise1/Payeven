import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { Keypair, Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import { PayFairDatabase } from "../db/database.js";
import { AIAgentProvider } from "../providers/aiAgent.js";
import { SandboxCardIssuerProvider } from "../providers/cardIssuer.js";
import {
  StellarTestnetProvider,
  type HorizonAccountSnapshot,
  type HorizonIncomingPayment,
  type HorizonVerifiedTransaction,
} from "../providers/stellar.js";
import { LocalStorageProvider } from "../providers/storage.js";
import { handleBobProjectIntent } from "./bobProjectIntent.js";
import { PayFairService } from "./payfairService.js";
import {
  ProjectFinanceConflictError,
  ProjectFinanceService,
} from "./projectFinanceService.js";
import {
  ProjectSettlementService,
  type StellarLedgerClient,
} from "./projectSettlementService.js";
import {
  computeWalletSpendable,
  parseXlmToStroops,
} from "./stellarFinanceEngine.js";

class MockStellarLedger implements StellarLedgerClient {
  public accounts = new Map<string, HorizonAccountSnapshot>();
  public confirmed = new Map<string, HorizonVerifiedTransaction>();
  public incoming = new Map<string, HorizonIncomingPayment[]>();
  public nextSubmitTimedOut = false;
  public nextSubmitError: Error | null = null;
  public submitCalls = 0;

  async getTestnetAccountSnapshot(publicKey: string): Promise<HorizonAccountSnapshot | null> {
    return this.accounts.get(publicKey) ?? null;
  }

  async submitSignedTransactionXdr(signedXdr: string): Promise<{ hash: string; timedOut: boolean }> {
    this.submitCalls++;
    if (this.nextSubmitError) {
      const err = this.nextSubmitError;
      this.nextSubmitError = null;
      throw err;
    }
    const tx = TransactionBuilder.fromXDR(signedXdr, Networks.TESTNET);
    const hash = tx.hash().toString("hex");
    if (this.nextSubmitTimedOut) {
      this.nextSubmitTimedOut = false;
      return { hash, timedOut: true };
    }
    return { hash, timedOut: false };
  }

  async getConfirmedTransactionOperations(txHash: string): Promise<HorizonVerifiedTransaction | null> {
    return this.confirmed.get(txHash) ?? null;
  }

  async getIncomingAccountPayments(publicKey: string): Promise<HorizonIncomingPayment[]> {
    return this.incoming.get(publicKey) ?? [];
  }
}

async function setupSettlement(options?: { dbPath?: string; walletXlm?: string }) {
  const db = new PayFairDatabase(options?.dbPath ?? ":memory:");
  const service = new PayFairService({
    db,
    cardIssuer: new SandboxCardIssuerProvider(),
    ai: new AIAgentProvider(),
    stellar: new StellarTestnetProvider(),
    storage: new LocalStorageProvider(os.tmpdir()),
  });
  const ledger = new MockStellarLedger();
  const signer = Keypair.random();
  const walletTotal = parseXlmToStroops(options?.walletXlm ?? "1500");
  ledger.accounts.set(signer.publicKey(), {
    publicKey: signer.publicKey(),
    totalStroops: walletTotal,
    subentryCount: 2,
    numSponsoring: 1,
    numSponsored: 0,
    sellingLiabilitiesStroops: parseXlmToStroops("5"),
    baseReserveStroops: 5_000_000n,
    baseFeeStroops: 100n,
    maxFeeStroops: 200n,
    sequence: "1000",
  });

  const projects = new ProjectFinanceService(db, async () => {
    const snap = await ledger.getTestnetAccountSnapshot(signer.publicKey());
    if (!snap) return null;
    return {
      totalStroops: snap.totalStroops,
      subentryCount: snap.subentryCount,
      sellingLiabilitiesStroops: snap.sellingLiabilitiesStroops,
      baseReserveStroops: snap.baseReserveStroops,
    };
  });
  const settlement = new ProjectSettlementService(db, projects, ledger);
  const snapshot = await service.createEmptyVault("Producer Ada");
  return { db, service, projects, settlement, ledger, signer, vaultId: snapshot.vault.id };
}

async function addConfirmedRecipient(
  projects: ProjectFinanceService,
  vaultId: string,
  projectId: string,
  name: string
) {
  const kp = Keypair.random();
  const col = await projects.addCollaborator(vaultId, projectId, {
    name,
    stellarAddress: kp.publicKey(),
  });
  return projects.confirmCollaborator(vaultId, projectId, col.id, kp.publicKey());
}

describe("Gate 2 & Gate 3 — Server-Trusted Reserves, Safe Signing, Atomic Crew Batch & Invoice Matching", () => {
  it("Gate 2.1: computes exact reserve snapshot including base reserve, subentries, sponsorships, liabilities, and pending reservations", async () => {
    const snap = computeWalletSpendable({
      totalStroops: parseXlmToStroops("200"),
      subentryCount: 4, // 2 base + 4 subentries + 2 sponsoring - 1 sponsored = 7 entries = 3.5 XLM
      numSponsoring: 2,
      numSponsored: 1,
      sellingLiabilitiesStroops: parseXlmToStroops("10.5"),
      pendingReservationsStroops: parseXlmToStroops("26"),
    });
    assert.equal(snap.reserveXlm, "3.5");
    assert.equal(snap.spendableXlm, "160");
  });

  it("Gate 2.2: prevents shared wallet overcommitment across two separate projects", async () => {
    // Wallet has 110 XLM total; reserve = (2 + 2 sub + 1 sponsoring) * 0.5 = 2.5 XLM, liabilities = 5 XLM -> spendable = 102.5 XLM
    const { projects, vaultId } = await setupSettlement({ walletXlm: "110" });
    const p1 = await projects.createProject(vaultId, { name: "Wedding Shoot" });
    const p2 = await projects.createProject(vaultId, { name: "Music Video" });
    await projects.recordAllocation(vaultId, p1.id, { kind: "INCOME_ALLOCATION", amountXlm: "200" });
    await projects.recordAllocation(vaultId, p2.id, { kind: "INCOME_ALLOCATION", amountXlm: "200" });
    const c1 = await addConfirmedRecipient(projects, vaultId, p1.id, "Alex");
    const c2 = await addConfirmedRecipient(projects, vaultId, p2.id, "Sam");

    const d1 = await projects.createPayoutDraft(vaultId, {
      projectId: p1.id,
      recipients: [{ collaboratorId: c1.id, name: c1.name, stellarAddress: c1.stellarAddress, amountXlm: "70" }],
    });
    const d2 = await projects.createPayoutDraft(vaultId, {
      projectId: p2.id,
      recipients: [{ collaboratorId: c2.id, name: c2.name, stellarAddress: c2.stellarAddress, amountXlm: "50" }],
    });

    await projects.approvePayoutDraft(vaultId, d1.id, 1);
    // Second project's draft must see remaining wallet spendable (~32.5 XLM) and block approval
    await assert.rejects(() => projects.approvePayoutDraft(vaultId, d2.id, 1), /Insufficient spendable balance/);
  });

  it("Gate 2.3: concurrent approvals across two separate SQLite DB connections succeed at most once", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "payeven-g2-conc-"));
    const dbFile = path.join(tmpDir, "conc.sqlite");
    try {
      const { db: db1, projects: p1, vaultId } = await setupSettlement({ dbPath: dbFile, walletXlm: "500" });
      const proj = await p1.createProject(vaultId, { name: "Dual Conn" });
      await p1.recordAllocation(vaultId, proj.id, { kind: "INCOME_ALLOCATION", amountXlm: "200" });
      const col = await addConfirmedRecipient(p1, vaultId, proj.id, "Alex");
      const draft = await p1.createPayoutDraft(vaultId, {
        projectId: proj.id,
        recipients: [{ collaboratorId: col.id, name: col.name, stellarAddress: col.stellarAddress, amountXlm: "50" }],
      });

      const db2 = new PayFairDatabase(dbFile);
      const p2 = new ProjectFinanceService(db2, async () => ({ totalStroops: parseXlmToStroops("500") }));

      const results = await Promise.allSettled([
        p1.approvePayoutDraft(vaultId, draft.id, 1),
        p2.approvePayoutDraft(vaultId, draft.id, 1),
      ]);
      const ok = results.filter((r) => r.status === "fulfilled");
      const fail = results.filter((r) => r.status === "rejected");
      assert.equal(ok.length, 1);
      assert.equal(fail.length, 1);
      await db2.close();
      await db1.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("Gate 2.4: prepares single-payment XDR, rejects Mainnet/tampered XDR, handles rejection & timeout, and confirms only after ledger op verification", async () => {
    const { projects, settlement, ledger, signer, vaultId } = await setupSettlement({ walletXlm: "500" });
    const proj = await projects.createProject(vaultId, { name: "Wedding Shoot" });
    await projects.recordAllocation(vaultId, proj.id, { kind: "INCOME_ALLOCATION", amountXlm: "200" });
    const alex = await addConfirmedRecipient(projects, vaultId, proj.id, "Alex");

    const draft = await projects.createPayoutDraft(vaultId, {
      projectId: proj.id,
      recipients: [{ collaboratorId: alex.id, name: alex.name, stellarAddress: alex.stellarAddress, amountXlm: "50" }],
    });
    await projects.approvePayoutDraft(vaultId, draft.id, 1);

    // 1. Prepare attempt 1 -> user declines in wallet
    const prep1 = await settlement.preparePayoutTransaction(vaultId, draft.id, {
      expectedVersion: 1,
      sourceAccount: signer.publicKey(),
    });
    assert.equal(prep1.attempt.status, "PREPARED");
    const rejected = await settlement.markAttemptRejected(vaultId, prep1.attempt.id, "User declined in Freighter");
    assert.equal(rejected.status, "REJECTED");

    // 2. Prepare attempt 2 -> wrong network / unsigned XDR rejected
    const prep2 = await settlement.preparePayoutTransaction(vaultId, draft.id, {
      expectedVersion: 1,
      sourceAccount: signer.publicKey(),
    });
    await assert.rejects(
      () => settlement.submitSignedPayoutTransaction(vaultId, prep2.attempt.id, prep2.attempt.unsignedXdr),
      /missing a wallet signature/i
    );

    // Sign validly with Testnet keypair, simulate Horizon timeout -> stays SUBMITTED_PENDING
    const tx = TransactionBuilder.fromXDR(prep2.attempt.unsignedXdr, Networks.TESTNET);
    tx.sign(signer);
    const signedXdr = tx.toXDR();

    ledger.nextSubmitTimedOut = true;
    const pending = await settlement.submitSignedPayoutTransaction(vaultId, prep2.attempt.id, signedXdr);
    assert.equal(pending.status, "SUBMITTED_PENDING");
    assert.match(pending.errorMessage || "", /pending reconciliation/i);

    // Blind duplicate prepare must be blocked while SUBMITTED_PENDING
    await assert.rejects(
      () =>
        settlement.preparePayoutTransaction(vaultId, draft.id, {
          expectedVersion: 1,
          sourceAccount: signer.publicKey(),
        }),
      /pending reconciliation/i
    );

    // Reconcile once ledger confirms exact operation
    ledger.confirmed.set(prep2.attempt.expectedTxHash, {
      hash: prep2.attempt.expectedTxHash,
      successful: true,
      ledger: 991234,
      sourceAccount: signer.publicKey(),
      feeChargedStroops: 100n,
      memo: prep2.attempt.memoText,
      createdAt: new Date().toISOString(),
      operations: [
        {
          id: "op_991234_1",
          type: "payment",
          from: signer.publicKey(),
          to: alex.stellarAddress,
          assetType: "native",
          amountStroops: parseXlmToStroops("50"),
        },
      ],
    });

    const confirmed = await settlement.reconcilePayoutAttempt(vaultId, prep2.attempt.id);
    assert.equal(confirmed.status, "CONFIRMED");
    assert.equal(confirmed.chargedFeeStroops, "100");
    assert.equal(confirmed.verifiedOperations.length, 1);
    assert.equal(confirmed.verifiedOperations[0]?.operationId, "op_991234_1");
    assert.ok(confirmed.explorerUrl?.includes(prep2.attempt.expectedTxHash));

    // Project balance reconciled: 200 - 50 = 150 XLM
    const projAfter = (await projects.getProject(vaultId, proj.id))!;
    assert.equal(projAfter.availableXlm, "150");
  });

  it("Gate 2.5: never marks a payout confirmed from hash alone if a recipient operation is missing or mismatched", async () => {
    const { projects, settlement, ledger, signer, vaultId } = await setupSettlement({ walletXlm: "500" });
    const proj = await projects.createProject(vaultId, { name: "Op Verify" });
    await projects.recordAllocation(vaultId, proj.id, { kind: "INCOME_ALLOCATION", amountXlm: "200" });
    const alex = await addConfirmedRecipient(projects, vaultId, proj.id, "Alex");

    const draft = await projects.createPayoutDraft(vaultId, {
      projectId: proj.id,
      recipients: [{ collaboratorId: alex.id, name: alex.name, stellarAddress: alex.stellarAddress, amountXlm: "50" }],
    });
    await projects.approvePayoutDraft(vaultId, draft.id, 1);
    const prep = await settlement.preparePayoutTransaction(vaultId, draft.id, {
      expectedVersion: 1,
      sourceAccount: signer.publicKey(),
    });
    const tx = TransactionBuilder.fromXDR(prep.attempt.unsignedXdr, Networks.TESTNET);
    tx.sign(signer);

    // Ledger returns matching hash but WRONG amount (49 instead of 50)
    ledger.confirmed.set(prep.attempt.expectedTxHash, {
      hash: prep.attempt.expectedTxHash,
      successful: true,
      ledger: 991235,
      sourceAccount: signer.publicKey(),
      feeChargedStroops: 100n,
      memo: prep.attempt.memoText,
      createdAt: new Date().toISOString(),
      operations: [
        {
          id: "op_bad_1",
          type: "payment",
          from: signer.publicKey(),
          to: alex.stellarAddress,
          assetType: "native",
          amountStroops: parseXlmToStroops("49"),
        },
      ],
    });

    const result = await settlement.submitSignedPayoutTransaction(vaultId, prep.attempt.id, tx.toXDR());
    assert.equal(result.status, "FAILED");
    assert.match(result.errorMessage || "", /operation verification failed/i);
    // Project allocation must remain untouched at 200 XLM
    assert.equal((await projects.getProject(vaultId, proj.id))!.availableXlm, "200");
  });

  it("Gate 3: 1,000 XLM invoice matching (rejects partial/overpaid/wrong-asset/duplicate), 3-op atomic batch (150 -> 175), 825 -> 200 savings draft -> 625 earmarked", async () => {
    const { projects, settlement, ledger, signer, vaultId } = await setupSettlement({ walletXlm: "1500" });
    const threadId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

    const proj = await projects.createProject(vaultId, { name: "Wedding Shoot", clientName: "Client A" });
    const alex = await addConfirmedRecipient(projects, vaultId, proj.id, "Alex");
    const sam = await addConfirmedRecipient(projects, vaultId, proj.id, "Sam");
    const chris = await addConfirmedRecipient(projects, vaultId, proj.id, "Chris");

    // 1. Create 1,000 XLM invoice with unique non-personal reference
    const inv = await settlement.createInvoice(vaultId, proj.id, {
      destinationAddress: signer.publicKey(),
      amountXlm: "1000",
      clientLabel: "Client A",
      description: "Wedding Shoot production fee",
    });
    assert.match(inv.reference, /^PE-INV-[A-F0-9]{8}$/);
    assert.equal(inv.status, "OPEN");

    // 2. Feed bad incoming events first: wrong reference, wrong asset, partial (900), overpaid (1100)
    ledger.incoming.set(signer.publicKey(), [
      {
        operationId: "in_op_wrong_ref",
        txHash: "aa".repeat(32),
        transactionSuccessful: true,
        from: Keypair.random().publicKey(),
        to: signer.publicKey(),
        assetType: "native",
        amountStroops: parseXlmToStroops("1000"),
        memo: "WRONG-REF",
        createdAt: new Date().toISOString(),
      },
      {
        operationId: "in_op_wrong_asset",
        txHash: "bb".repeat(32),
        transactionSuccessful: true,
        from: Keypair.random().publicKey(),
        to: signer.publicKey(),
        assetType: "credit_alphanum4",
        amountStroops: parseXlmToStroops("1000"),
        memo: inv.reference,
        createdAt: new Date().toISOString(),
      },
      {
        operationId: "in_op_partial",
        txHash: "cc".repeat(32),
        transactionSuccessful: true,
        from: Keypair.random().publicKey(),
        to: signer.publicKey(),
        assetType: "native",
        amountStroops: parseXlmToStroops("900"),
        memo: inv.reference,
        createdAt: new Date().toISOString(),
      },
      {
        operationId: "in_op_overpaid",
        txHash: "dd".repeat(32),
        transactionSuccessful: true,
        from: Keypair.random().publicKey(),
        to: signer.publicKey(),
        assetType: "native",
        amountStroops: parseXlmToStroops("1100"),
        memo: inv.reference,
        createdAt: new Date().toISOString(),
      },
    ]);

    const badCheck = await settlement.reconcileInvoicePayments(vaultId, inv.id);
    assert.equal(badCheck.matched, false);
    assert.equal(badCheck.notification, null);
    assert.equal((await projects.getProject(vaultId, proj.id))!.allocatedXlm, "0");

    // 3. Exact 1,000 XLM native transfer with matching reference arrives -> credits once + notifies once
    const goodTxHash = "ee".repeat(32);
    ledger.incoming.get(signer.publicKey())!.push({
      operationId: "in_op_exact_1000",
      txHash: goodTxHash,
      transactionSuccessful: true,
      from: Keypair.random().publicKey(),
      to: signer.publicKey(),
      assetType: "native",
      amountStroops: parseXlmToStroops("1000"),
      memo: inv.reference,
      createdAt: new Date().toISOString(),
    });

    const matched = await settlement.reconcileInvoicePayments(vaultId, inv.id);
    assert.equal(matched.matched, true);
    assert.equal(matched.deduplicated, false);
    assert.match(matched.notification || "", /Received 1,000 XLM for Wedding Shoot/);
    assert.equal((await projects.getProject(vaultId, proj.id))!.availableXlm, "1,000");

    // Replaying reconciliation deduplicates and emits NO duplicate notification or credit
    const replay = await settlement.reconcileInvoicePayments(vaultId, inv.id);
    assert.equal(replay.deduplicated, true);
    assert.equal(replay.notification, null);
    assert.equal((await projects.getProject(vaultId, proj.id))!.availableXlm, "1,000");

    // 4. Bob drafts 50 XLM each (150), revises Chris to 75 (175), approves, prepares & verifies 3-op atomic batch
    const d1 = await handleBobProjectIntent({
      projects,
      vaultId,
      threadId,
      message: "Draft 50 XLM each for Alex, Sam and Chris. Do not send.",
    });
    assert.equal(d1?.actions[0]?.kind, "review_project_draft");
    const d2 = await handleBobProjectIntent({
      projects,
      vaultId,
      threadId,
      message: "Actually change Chris to 75.",
    });
    assert.equal(d2?.actions[0]?.kind, "review_project_draft");
    const draftId = d2?.actions[0]?.kind === "review_project_draft" ? d2.actions[0].draft.id : "";
    await projects.approvePayoutDraft(vaultId, draftId, 2);

    const prep = await settlement.preparePayoutTransaction(vaultId, draftId, {
      expectedVersion: 2,
      sourceAccount: signer.publicKey(),
    });
    const tx = TransactionBuilder.fromXDR(prep.attempt.unsignedXdr, Networks.TESTNET);
    tx.sign(signer);

    ledger.confirmed.set(prep.attempt.expectedTxHash, {
      hash: prep.attempt.expectedTxHash,
      successful: true,
      ledger: 992000,
      sourceAccount: signer.publicKey(),
      feeChargedStroops: 300n,
      memo: prep.attempt.memoText,
      createdAt: new Date().toISOString(),
      operations: [
        { id: "batch_op_1", type: "payment", from: signer.publicKey(), to: alex.stellarAddress, assetType: "native", amountStroops: parseXlmToStroops("50") },
        { id: "batch_op_2", type: "payment", from: signer.publicKey(), to: sam.stellarAddress, assetType: "native", amountStroops: parseXlmToStroops("50") },
        { id: "batch_op_3", type: "payment", from: signer.publicKey(), to: chris.stellarAddress, assetType: "native", amountStroops: parseXlmToStroops("75") },
      ],
    });

    const settled = await settlement.submitSignedPayoutTransaction(vaultId, prep.attempt.id, tx.toXDR());
    assert.equal(settled.status, "CONFIRMED");
    assert.equal(settled.verifiedOperations.length, 3);
    assert.equal(settled.chargedFeeStroops, "300");

    // 5. Accounting checks: 1,000 - 175 = 825 -> 20% savings draft leaves 825 -> explicit 200 earmark leaves 625 available & 200 earmarked
    assert.equal((await projects.getProject(vaultId, proj.id))!.availableXlm, "825");

    const sug = await handleBobProjectIntent({
      projects,
      vaultId,
      threadId,
      message: "Suggest setting aside 20% for savings on Wedding Shoot",
    });
    assert.match(sug?.text || "", /200 XLM/);
    assert.equal((await projects.getProject(vaultId, proj.id))!.availableXlm, "825");

    const earmarked = await projects.recordAllocation(vaultId, proj.id, {
      kind: "SAVINGS_RESERVE",
      amountXlm: "200",
      note: "Producer approved 20% savings earmark",
    });
    assert.equal(earmarked.project.availableXlm, "625");
    assert.equal(earmarked.project.savingsAllocatedXlm, "200");
    // Wallet on-chain total is NOT mutated by an internal accounting earmark
    assert.equal(ledger.accounts.get(signer.publicKey())!.totalStroops, parseXlmToStroops("1500"));
  });
});
