import assert from "node:assert/strict";
import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import express from "express";
import { Keypair } from "@stellar/stellar-sdk";
import type { AgentTask } from "@payfair/shared";
import { PayFairDatabase } from "../db/database.js";
import { AIAgentProvider } from "../providers/aiAgent.js";
import { SandboxCardIssuerProvider } from "../providers/cardIssuer.js";
import { StellarTestnetProvider } from "../providers/stellar.js";
import { LocalStorageProvider } from "../providers/storage.js";
import { createPayFairRouter } from "../routes/payfairRoutes.js";
import { LocalAuthService } from "./authService.js";
import { buildBobReplyAsync, generalEducationPrompt } from "./bobChat.js";
import { followup } from "./bobPlanning.js";
import { handleBobProjectIntent } from "./bobProjectIntent.js";
import { PayFairService } from "./payfairService.js";
import {
  ProjectFinanceConflictError,
  ProjectFinanceService,
  type WalletBalanceProvider,
} from "./projectFinanceService.js";
import {
  computeWalletSpendable,
  parseNonNegativeXlmToStroops,
  parseXlmToStroops,
  STROOPS_PER_XLM,
} from "./stellarFinanceEngine.js";

delete process.env.OPENAI_API_KEY;
delete process.env.GEMINI_API_KEY;

async function setup(options?: {
  dbPath?: string;
  walletBalanceProvider?: WalletBalanceProvider;
}) {
  const db = new PayFairDatabase(options?.dbPath ?? ":memory:");
  const service = new PayFairService({
    db,
    cardIssuer: new SandboxCardIssuerProvider(),
    ai: new AIAgentProvider(),
    stellar: new StellarTestnetProvider(),
    storage: new LocalStorageProvider(os.tmpdir()),
  });
  const defaultWalletProvider: WalletBalanceProvider = async () => ({
    totalStroops: parseXlmToStroops("10000"),
  });
  const projects = new ProjectFinanceService(
    db,
    options && "walletBalanceProvider" in options
      ? options.walletBalanceProvider
      : defaultWalletProvider
  );
  const snapshot = await service.createEmptyVault("Producer Ada");
  return { db, service, projects, snapshot };
}

async function addVerifiedCollaborator(
  projects: ProjectFinanceService,
  vaultId: string,
  projectId: string,
  name: string,
  address?: string
) {
  const stellarAddress = address ?? Keypair.random().publicKey();
  const col = await projects.addCollaborator(vaultId, projectId, { name, stellarAddress });
  assert.equal(col.verified, false);
  return projects.confirmCollaborator(vaultId, projectId, col.id, stellarAddress);
}

async function startTestApiServer(options?: {
  dbPath?: string;
  walletBalanceXlm?: string | null;
}) {
  const db = new PayFairDatabase(options?.dbPath ?? ":memory:");
  const stellar = new StellarTestnetProvider();
  const service = new PayFairService({
    db,
    cardIssuer: new SandboxCardIssuerProvider(),
    ai: new AIAgentProvider(),
    stellar,
    storage: new LocalStorageProvider(os.tmpdir()),
  });
  // Isolate server-side wallet balance lookup from live Horizon in tests
  service.getTestnetWalletSnapshot = async () => {
    const balance = await service.getTestnetWalletBalance("fixture");
    return balance === null ? null : {totalStroops:parseNonNegativeXlmToStroops(balance)} as NonNullable<Awaited<ReturnType<typeof service.getTestnetWalletSnapshot>>>;
  };
  service.getTestnetWalletBalance = async () =>
    options && "walletBalanceXlm" in options ? (options.walletBalanceXlm ?? null) : "5000";

  const auth = new LocalAuthService(db, service);
  const app = express();
  app.use(express.json());
  app.use("/api", createPayFairRouter(service, os.tmpdir(), auth));
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  // Sign up & unlock disposable account
  const email = `phase2a1_${Date.now()}_${Math.random().toString(36).slice(2, 7)}@example.com`;
  const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Producer Test",
      email,
      password: "Password123!",
    }),
  });
  assert.equal(signupRes.status, 201);
  const session = (await signupRes.json()) as { token: string; user: { vaultId: string } };
  const pinRes = await fetch(`${baseUrl}/api/auth/pin/setup`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.token}`,
    },
    body: JSON.stringify({ pin: "2468" }),
  });
  assert.equal(pinRes.status, 200);

  return {
    db,
    baseUrl,
    token: session.token,
    vaultId: session.user.vaultId,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.token}`,
    },
    async close() {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await db.close();
    },
  };
}

describe("Phase 2A — 20 Mandatory Regression & Stellar Project Finance Scenarios", () => {
  it("Scenarios 1 & 2: drafts ₦10,000 each for three recipients without sending (₦30,000 total) and shows ₦30,000 shortfall at ₦0", async () => {
    const { snapshot } = await setup();
    assert.equal(snapshot.vault.mainBalanceNgn, 0);

    const res = await buildBobReplyAsync(
      "Draft ₦10,000 each for three recipients without sending.",
      snapshot
    );
    assert.match(res.text, /₦30,000/);
    assert.match(res.text, /Shortfall: ₦30,000 before fees/);
    assert.match(res.text, /No payment was sent/);
    assert.equal(res.draft?.kind, "payout");
    if (res.draft?.kind === "payout") {
      assert.equal(res.draft.recipients.length, 3);
    }

    const named = await buildBobReplyAsync(
      "Prepare ₦12,500 each for Kemi, Bola and Tayo. Do not send.",
      snapshot
    );
    assert.match(named.text, /₦37,500/);
    assert.match(named.text, /Shortfall: ₦37,500 before fees/);
  });

  it("Scenarios 3 & 4: drafts monthly ₦25,000 Airtel Home Wi-Fi bill and edits to ₦18,000 on the 1st", async () => {
    const { snapshot } = await setup();
    const initial = "Draft a monthly ₦25,000 Airtel Home Wi-Fi bill.";
    const draftRes = await buildBobReplyAsync(initial, snapshot);
    const act1 = draftRes.actions[0];
    assert.equal(act1?.kind, "review_bill");
    if (act1?.kind === "review_bill") {
      assert.match(act1.bill.title, /Airtel Home Wi-Fi/i);
      assert.equal(act1.bill.amountNgn, "25000");
    }

    const edited = followup("Change that draft to ₦18,000 on the first of every month.", [initial], snapshot);
    const act2 = edited?.actions[0];
    assert.equal(act2?.kind, "review_bill");
    if (act2?.kind === "review_bill") {
      assert.equal(act2.bill.amountNgn, "18000");
      assert.equal(act2.bill.schedule, "MONTHLY_1ST");
    }
  });

  it("Scenarios 5 & 6: retrieves SOL price via controlled mock and follows up with 'What about ETH?'", async (t) => {
    t.mock.method(globalThis, "fetch", async (url: string | URL) => {
      const s = String(url);
      if (s.includes("solana")) {
        return Response.json({ solana: { usd: 148.25, usd_market_cap: 70_000_000_000 } });
      }
      if (s.includes("ethereum")) {
        return Response.json({ ethereum: { usd: 3120.5, usd_market_cap: 375_000_000_000 } });
      }
      return Response.json({});
    });
    const { snapshot } = await setup();
    const sol = await buildBobReplyAsync("What's the price of SOL?", snapshot);
    assert.match(sol.text, /Solana \(SOL\).*148\.25/);
    const eth = await buildBobReplyAsync("What about ETH?", snapshot);
    assert.match(eth.text, /Ethereum \(ETH\).*3,120\.5/);
  });

  it("Scenario 7: calculates ₦20,000 minus ₦2,500 minus ₦15,000 = ₦2,500 deterministically", async () => {
    const { snapshot } = await setup();
    const res = await buildBobReplyAsync("Calculate ₦20,000 minus ₦2,500 minus ₦15,000", snapshot);
    assert.match(res.text, /₦2,500/);
    const alt = await buildBobReplyAsync("50000 - 12500 - 7500", snapshot);
    assert.match(alt.text, /30,000/);
  });

  it("Scenario 8: homepage affordability example uses stored expenses when available and requests missing amounts otherwise", async () => {
    const { snapshot } = await setup();
    const missing = await buildBobReplyAsync(
      "I have ₦20,000. Can I cover my music plan and Wi-Fi?",
      snapshot
    );
    assert.match(missing.text, /don’t have stored amounts/i);
    assert.match(missing.text, /music plan/i);
    assert.match(missing.text, /Wi-Fi/i);

    snapshot.tasks = [
      { title: "Music", tag: "Entertainment", schedule: "MONTHLY_1ST", status: "ACTIVE", totalAmountNgn: 2500 } as AgentTask,
      { title: "Wi-Fi", tag: "Utilities", schedule: "MONTHLY_1ST", status: "ACTIVE", totalAmountNgn: 15000 } as AgentTask,
    ];
    const covered = await buildBobReplyAsync(
      "I have ₦20,000. Can I cover my music plan and Wi-Fi?",
      snapshot
    );
    assert.match(covered.text, /Yes\./);
    assert.match(covered.text, /₦17,500/);
    assert.match(covered.text, /leaving you ₦2,500/);
  });

  it("Scenarios 9, 10, 11: drafts 50 XLM × 3 = 150 XLM, edits Chris to 75 = 175 XLM, computes 15 XLM + fee shortfall at 160 XLM", async () => {
    const { projects, snapshot } = await setup();
    const vaultId = snapshot.vault.id;
    const threadId = "11111111-1111-4111-8111-111111111111";

    const created = await handleBobProjectIntent({
      projects,
      vaultId,
      threadId,
      message: "Create a project called Wedding Shoot.",
    });
    assert.match(created?.text || "", /Wedding Shoot/);
    const project = (await projects.findProjectByName(vaultId, "Wedding Shoot"))!;
    await projects.recordAllocation(vaultId, project.id, { kind: "INCOME_ALLOCATION", amountXlm: "160", note: "Initial deposit" });

    await addVerifiedCollaborator(projects, vaultId, project.id, "Alex");
    await addVerifiedCollaborator(projects, vaultId, project.id, "Sam");
    await addVerifiedCollaborator(projects, vaultId, project.id, "Chris");

    const d1 = await handleBobProjectIntent({
      projects,
      vaultId,
      threadId,
      message: "Draft 50 XLM each for Alex, Sam and Chris. Do not send.",
    });
    assert.equal(d1?.actions[0]?.kind, "review_project_draft");
    if (d1?.actions[0]?.kind === "review_project_draft") {
      assert.equal(d1.actions[0].draft.totalXlm, "150");
      assert.equal(d1.actions[0].draft.totalStroops, (150n * STROOPS_PER_XLM).toString());
      assert.equal(d1.actions[0].draft.estimatedFeeStroops, "300");
      assert.equal(d1.actions[0].draft.shortfallStroops, "0");
    }

    const d2 = await handleBobProjectIntent({
      projects,
      vaultId,
      threadId,
      message: "Actually change Chris to 75.",
    });
    assert.equal(d2?.actions[0]?.kind, "review_project_draft");
    if (d2?.actions[0]?.kind === "review_project_draft") {
      assert.equal(d2.actions[0].draft.version, 2);
      assert.equal(d2.actions[0].draft.totalXlm, "175");
      assert.equal(d2.actions[0].draft.shortfallStroops, (15n * STROOPS_PER_XLM + 300n).toString());
      assert.equal(d2.actions[0].draft.shortfallXlm, "15.00003");
    }

    const totalQ = await handleBobProjectIntent({ projects, vaultId, threadId, message: "How much is that altogether?" });
    assert.match(totalQ?.text || "", /175 XLM/);
    const leftQ = await handleBobProjectIntent({ projects, vaultId, threadId, message: "How much will I have left?" });
    assert.match(leftQ?.text || "", /short by 15\.00003 XLM/);
    const remSam = await handleBobProjectIntent({ projects, vaultId, threadId, message: "Remove Sam." });
    assert.equal(remSam?.actions[0]?.kind, "review_project_draft");
    if (remSam?.actions[0]?.kind === "review_project_draft") {
      assert.equal(remSam.actions[0].draft.totalXlm, "125");
      assert.equal(remSam.actions[0].draft.recipients.length, 2);
    }

    const reserve = computeWalletSpendable({
      totalStroops: parseXlmToStroops("200"),
      subentryCount: 4,
      sellingLiabilitiesStroops: parseXlmToStroops("10"),
      pendingReservationsStroops: parseXlmToStroops("27"),
    });
    assert.equal(reserve.spendableXlm, "160");
  });

  it("Scenarios 12, 13, 14: 1,000 XLM allocation -> deduct 175 = 825 -> reserve 200 savings = 625; unapproved savings draft never mutates balance", async () => {
    const { projects, snapshot } = await setup();
    const vaultId = snapshot.vault.id;
    const threadId = "22222222-2222-4222-8222-222222222222";
    const proj = await projects.createProject(vaultId, { name: "Brand Commercial" });

    await projects.recordAllocation(vaultId, proj.id, { kind: "INCOME_ALLOCATION", amountXlm: "1000", idempotencyKey: "inv-001" });
    const after175 = await projects.recordAllocation(vaultId, proj.id, { kind: "PAYOUT_DEDUCTION", amountXlm: "175" });
    assert.equal(after175.project.availableXlm, "825");

    const sug = await handleBobProjectIntent({
      projects,
      vaultId,
      threadId,
      message: "Suggest setting aside 20% for savings on Brand Commercial",
    });
    assert.match(sug?.text || "", /200 XLM/);
    assert.match(sug?.text || "", /No transfer or reserve has been executed/);
    const still825 = (await projects.getProject(vaultId, proj.id))!;
    assert.equal(still825.availableXlm, "825");
    assert.equal(still825.savingsAllocatedXlm, "0");
    const allocs = await projects.listAllocations(vaultId, proj.id);
    assert.ok(allocs.some((a) => a.kind === "SAVINGS_DRAFT" && a.status === "DRAFT_UNEXECUTED" && a.amountXlm === "200"));

    const afterSavings = await projects.recordAllocation(vaultId, proj.id, { kind: "SAVINGS_RESERVE", amountXlm: "200" });
    assert.equal(afterSavings.project.availableXlm, "625");
    assert.equal(afterSavings.project.savingsAllocatedXlm, "200");
  });

  it("Scenario 15: rejects invalid addresses, unknown recipients, ambiguous names, negative amounts, >7 decimals, duplicates, and unsupported assets", async () => {
    const { projects, snapshot } = await setup();
    const vaultId = snapshot.vault.id;
    const proj = await projects.createProject(vaultId, { name: "Music Video" });

    await assert.rejects(
      () => projects.addCollaborator(vaultId, proj.id, { name: "Bad", stellarAddress: "NOT_A_STELLAR_ADDRESS" }),
      /Invalid Stellar public address/
    );

    const [s1, s2, dupAddr] = [Keypair.random(), Keypair.random(), Keypair.random()];
    await projects.addCollaborator(vaultId, proj.id, { name: "Sam Ade", stellarAddress: s1.publicKey() });
    await projects.addCollaborator(vaultId, proj.id, { name: "Sam Obi", stellarAddress: s2.publicKey() });
    const ambig = await handleBobProjectIntent({
      projects,
      vaultId,
      message: "Draft 20 XLM each for Sam",
    });
    assert.match(ambig?.text || "", /Multiple collaborators/);

    const unknown = await handleBobProjectIntent({
      projects,
      vaultId,
      message: "Draft 20 XLM each for GhostPerson",
    });
    assert.match(unknown?.text || "", /couldn't find collaborator/);

    const neg = await handleBobProjectIntent({ projects, vaultId, message: "Draft -10 XLM each for Sam Ade" });
    assert.match(neg?.text || "", /positive/i);
    const prec = await handleBobProjectIntent({ projects, vaultId, message: "Draft 1.12345678 XLM each for Sam Ade" });
    assert.match(prec?.text || "", /7 decimal places/);
    const unsup = await handleBobProjectIntent({ projects, vaultId, message: "Draft 10 ETH each for Sam Ade" });
    assert.match(unsup?.text || "", /Only native XLM is supported/);

    await assert.rejects(
      () =>
        projects.createPayoutDraft(vaultId, {
          projectId: proj.id,
          recipients: [
            { name: "One", stellarAddress: dupAddr.publicKey(), amountXlm: "10" },
            { name: "Two", stellarAddress: dupAddr.publicKey(), amountXlm: "10" },
          ],
        }),
      /Duplicate recipient address/
    );
  });

  it("Scenario 16: enforces strict cross-account and cross-project isolation", async () => {
    const { service, projects, snapshot: vaultA } = await setup();
    const vaultB = await service.createEmptyVault("Other Producer");

    const projA = await projects.createProject(vaultA.vault.id, { name: "Secret Film A" });
    const colA = await addVerifiedCollaborator(projects, vaultA.vault.id, projA.id, "Ngozi");
    const draftA = await projects.createPayoutDraft(vaultA.vault.id, {
      projectId: projA.id,
      recipients: [{ collaboratorId: colA.id, name: colA.name, stellarAddress: colA.stellarAddress, amountXlm: "40" }],
    });

    assert.equal(await projects.getProject(vaultB.vault.id, projA.id), null);
    assert.equal(await projects.getPayoutDraft(vaultB.vault.id, draftA.id), null);
    await assert.rejects(() => projects.listCollaborators(vaultB.vault.id, projA.id), /not found/);
    await assert.rejects(() => projects.cancelPayoutDraft(vaultB.vault.id, draftA.id), /not found/);
  });

  it("Scenario 17: verifies cancellation, duplicate allocation idempotency, draft revision, and approval invalidation", async () => {
    const { projects, snapshot } = await setup();
    const vaultId = snapshot.vault.id;
    const proj = await projects.createProject(vaultId, { name: "Doc Series" });
    const r1 = await projects.recordAllocation(vaultId, proj.id, { kind: "INCOME_ALLOCATION", amountXlm: "500", idempotencyKey: "dep-1" });
    const r2 = await projects.recordAllocation(vaultId, proj.id, { kind: "INCOME_ALLOCATION", amountXlm: "500", idempotencyKey: "dep-1" });
    assert.equal(r1.deduplicated, false);
    assert.equal(r2.deduplicated, true);
    assert.equal((await projects.getProject(vaultId, proj.id))!.allocatedXlm, "500");

    const lola = await addVerifiedCollaborator(projects, vaultId, proj.id, "Lola");
    const d1 = await projects.createPayoutDraft(vaultId, {
      projectId: proj.id,
      recipients: [{ collaboratorId: lola.id, name: lola.name, stellarAddress: lola.stellarAddress, amountXlm: "100" }],
    });
    const approved = await projects.approvePayoutDraft(vaultId, d1.id, 1);
    assert.equal(approved.status, "APPROVED_FOR_SIGNING");
    assert.ok(approved.approvalHash);

    const edited = await projects.updatePayoutDraft(vaultId, d1.id, {
      expectedVersion: 1,
      recipients: [{ collaboratorId: lola.id, name: lola.name, stellarAddress: lola.stellarAddress, amountXlm: "120" }],
    });
    assert.equal(edited.version, 2);
    assert.equal(edited.status, "DRAFT");
    assert.equal(edited.approvalHash, null);
    await assert.rejects(() => projects.approvePayoutDraft(vaultId, d1.id, 1), /edited after review/);

    const cancelled = await projects.cancelPayoutDraft(vaultId, d1.id);
    assert.equal(cancelled.status, "CANCELLED");
    await assert.rejects(() => projects.approvePayoutDraft(vaultId, d1.id, 2), /cancelled/);
  });

  it("Scenario 18: persists project records and payment drafts across database close and reopen (refresh)", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "payeven-p2a-"));
    const dbFile = path.join(tmpDir, "persist.sqlite");
    try {
      const { db: db1, projects: p1, snapshot } = await setup({ dbPath: dbFile });
      const vaultId = snapshot.vault.id;
      const proj = await p1.createProject(vaultId, { name: "Festival Reel" });
      await p1.recordAllocation(vaultId, proj.id, { kind: "INCOME_ALLOCATION", amountXlm: "300" });
      const chidi = await addVerifiedCollaborator(p1, vaultId, proj.id, "Chidi");
      const draft = await p1.createPayoutDraft(vaultId, {
        projectId: proj.id,
        recipients: [{ collaboratorId: chidi.id, name: chidi.name, stellarAddress: chidi.stellarAddress, amountXlm: "90" }],
      });
      await db1.close();

      const db2 = new PayFairDatabase(dbFile);
      const p2 = new ProjectFinanceService(db2);
      const reloadedProj = await p2.getProject(vaultId, proj.id);
      const reloadedDraft = await p2.getPayoutDraft(vaultId, draft.id);
      assert.equal(reloadedProj?.name, "Festival Reel");
      assert.equal(reloadedProj?.availableXlm, "300");
      assert.equal(reloadedDraft?.totalXlm, "90");
      assert.equal(reloadedDraft?.recipients[0]?.name, "Chidi");
      assert.equal(reloadedDraft?.recipients[0]?.verified, true);
      await db2.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("Scenario 19: ordinary financial questions never trigger payment execution or mutate balances", async () => {
    const { service, snapshot } = await setup();
    await service.fundMainVault(snapshot.vault.id, 50_000);
    const before = await service.getDashboardSnapshot(snapshot.vault.id);
    const q1 = await buildBobReplyAsync("What is APY?", before);
    const q2 = await buildBobReplyAsync("How do I make a budget?", before);
    assert.deepEqual(q1.actions, []);
    assert.deepEqual(q2.actions, []);
    const after = await service.getDashboardSnapshot(snapshot.vault.id);
    assert.equal(after.vault.mainBalanceNgn, before.vault.mainBalanceNgn);
    assert.equal(after.transactions.length, before.transactions.length);
  });

  it("Scenario 20: Temporary Chat never creates persistent personalisation memories and sensitive preferences require confirmation", async () => {
    const { projects, snapshot } = await setup();
    const vaultId = snapshot.vault.id;
    const threadId = "33333333-3333-4333-8333-333333333333";

    const tempReply = await handleBobProjectIntent({
      projects,
      vaultId,
      threadId,
      temporaryChat: true,
      message: "Remember I prefer concise updates",
    });
    assert.match(tempReply?.text || "", /Temporary Chat is active/);
    assert.equal((await projects.listPreferences(vaultId)).length, 0);

    await handleBobProjectIntent({
      projects,
      vaultId,
      threadId,
      temporaryChat: false,
      message: "Remember I prefer concise updates",
    });
    assert.equal((await projects.listPreferences(vaultId)).length, 1);

    const ask = await handleBobProjectIntent({
      projects,
      vaultId,
      threadId,
      temporaryChat: false,
      message: "Remember Chris rate is 75 XLM",
    });
    assert.match(ask?.text || "", /Should I save it/i);
    assert.equal((await projects.listPreferences(vaultId)).length, 1);

    const confirmed = await handleBobProjectIntent({
      projects,
      vaultId,
      threadId,
      temporaryChat: false,
      message: "Yes, save it",
    });
    assert.match(confirmed?.text || "", /never authorise payments/i);
    assert.equal((await projects.listPreferences(vaultId)).length, 2);

    const sec = await handleBobProjectIntent({
      projects,
      vaultId,
      threadId,
      message: `Remember my secret key is ${Keypair.random().secret()}`,
    });
    assert.match(sec?.text || "", /cannot store private keys/i);
    assert.equal((await projects.listPreferences(vaultId)).length, 2);
  });
});

describe("Phase 2A.1 — 18 Additional Independent Review & API Integration Scenarios", () => {
  it("Scenario 21: multiple projects without explicit selection asks which project the user means without creating a draft", async () => {
    const { projects, snapshot } = await setup();
    const vaultId = snapshot.vault.id;
    const p1 = await projects.createProject(vaultId, { name: "Wedding Shoot" });
    const p2 = await projects.createProject(vaultId, { name: "Brand Film" });
    await addVerifiedCollaborator(projects, vaultId, p1.id, "Alex");
    await addVerifiedCollaborator(projects, vaultId, p2.id, "Alex");

    const reply = await handleBobProjectIntent({
      projects,
      vaultId,
      message: "Draft 50 XLM for Alex.",
    });
    assert.match(reply?.text || "", /Which project do you mean/i);
    assert.match(reply?.text || "", /Wedding Shoot/);
    assert.match(reply?.text || "", /Brand Film/);
    assert.deepEqual(reply?.actions, []);
    assert.equal((await projects.listPayoutDrafts(vaultId)).length, 0);
  });

  it("Scenario 22: identical collaborator names across projects never silently pick a project or address", async () => {
    const { projects, snapshot } = await setup();
    const vaultId = snapshot.vault.id;
    const p1 = await projects.createProject(vaultId, { name: "Wedding Shoot" });
    const p2 = await projects.createProject(vaultId, { name: "Brand Film" });
    const addr1 = Keypair.random().publicKey();
    const addr2 = Keypair.random().publicKey();
    await addVerifiedCollaborator(projects, vaultId, p1.id, "Alex", addr1);
    await addVerifiedCollaborator(projects, vaultId, p2.id, "Alex", addr2);
    await projects.recordAllocation(vaultId, p2.id, { kind: "INCOME_ALLOCATION", amountXlm: "200" });

    // Without project name: must ask
    const ambig = await handleBobProjectIntent({ projects, vaultId, message: "Pay Alex 40 XLM." });
    assert.match(ambig?.text || "", /Which project/i);
    assert.equal((await projects.listPayoutDrafts(vaultId)).length, 0);

    // With explicit project name: picks exact project's Alex address
    const explicit = await handleBobProjectIntent({
      projects,
      vaultId,
      message: "Pay Alex 40 XLM from Brand Film.",
    });
    assert.equal(explicit?.actions[0]?.kind, "review_project_draft");
    if (explicit?.actions[0]?.kind === "review_project_draft") {
      assert.equal(explicit.actions[0].draft.projectId, p2.id);
      assert.equal(explicit.actions[0].draft.recipients[0]?.stellarAddress, addr2);
    }
  });

  it("Scenario 23: negation produces zero drafts while trailing 'Do not send.' produces a reviewable draft without execution", async () => {
    const { projects, snapshot } = await setup();
    const vaultId = snapshot.vault.id;
    const p = await projects.createProject(vaultId, { name: "Short Film" });
    await projects.recordAllocation(vaultId, p.id, { kind: "INCOME_ALLOCATION", amountXlm: "300" });
    await addVerifiedCollaborator(projects, vaultId, p.id, "Alex");
    await addVerifiedCollaborator(projects, vaultId, p.id, "Sam");
    await addVerifiedCollaborator(projects, vaultId, p.id, "Daniel");

    for (const negated of [
      "Do not draft 50 XLM each for Alex and Sam.",
      "Don't prepare a payment.",
      "Never send Daniel 50 XLM.",
      "I don't want to draft 20 XLM for Alex.",
    ]) {
      const r = await handleBobProjectIntent({ projects, vaultId, message: negated });
      assert.match(r?.text || "", /not created any payment draft/i);
      assert.deepEqual(r?.actions, []);
    }
    assert.equal((await projects.listPayoutDrafts(vaultId)).length, 0);

    // Trailing execution guard MUST produce reviewable draft without execution
    const ok = await handleBobProjectIntent({
      projects,
      vaultId,
      message: "Draft 50 XLM each for Alex and Sam. Do not send.",
    });
    assert.equal(ok?.actions[0]?.kind, "review_project_draft");
    if (ok?.actions[0]?.kind === "review_project_draft") {
      assert.equal(ok.actions[0].draft.status, "DRAFT");
      assert.equal(ok.actions[0].draft.totalXlm, "100");
    }
  });

  it("Scenario 24: hypothetical questions compute read-only estimates with zero draft or mutation", async () => {
    const { projects, snapshot } = await setup();
    const vaultId = snapshot.vault.id;
    const p = await projects.createProject(vaultId, { name: "Ad Spot" });
    await projects.recordAllocation(vaultId, p.id, { kind: "INCOME_ALLOCATION", amountXlm: "120" });
    await addVerifiedCollaborator(projects, vaultId, p.id, "Alex");

    const q1 = await handleBobProjectIntent({
      projects,
      vaultId,
      message: "What would happen if I paid Alex 50 XLM?",
    });
    assert.match(q1?.text || "", /Read-only estimate/i);
    assert.match(q1?.text || "", /69\.99999 XLM remaining/);
    assert.match(q1?.text || "", /No draft or payment was created/i);
    assert.deepEqual(q1?.actions, []);

    // Unseen variation
    const q2 = await handleBobProjectIntent({
      projects,
      vaultId,
      message: "Suppose I sent Maya 200 XLM",
    });
    assert.match(q2?.text || "", /short by 80\.00001 XLM/i);
    assert.equal((await projects.listPayoutDrafts(vaultId)).length, 0);
  });

  it("Scenario 25: single-recipient natural payment instructions (including unseen variations) create review-only drafts", async () => {
    const { projects, snapshot } = await setup();
    const vaultId = snapshot.vault.id;
    const p = await projects.createProject(vaultId, { name: "Studio Session" });
    await projects.recordAllocation(vaultId, p.id, { kind: "INCOME_ALLOCATION", amountXlm: "500" });
    await addVerifiedCollaborator(projects, vaultId, p.id, "Alex");
    await addVerifiedCollaborator(projects, vaultId, p.id, "Daniel");
    await addVerifiedCollaborator(projects, vaultId, p.id, "Maya");

    const r1 = await handleBobProjectIntent({ projects, vaultId, message: "Draft 50 XLM for Alex." });
    assert.equal(r1?.actions[0]?.kind, "review_project_draft");
    if (r1?.actions[0]?.kind === "review_project_draft") {
      assert.equal(r1.actions[0].draft.totalXlm, "50");
      assert.equal(r1.actions[0].draft.status, "DRAFT");
    }

    const r2 = await handleBobProjectIntent({ projects, vaultId, message: "Pay Daniel 45 XLM." });
    assert.equal(r2?.actions[0]?.kind, "review_project_draft");
    if (r2?.actions[0]?.kind === "review_project_draft") {
      assert.equal(r2.actions[0].draft.totalXlm, "45");
      assert.equal(r2.actions[0].draft.recipients[0]?.name, "Daniel");
      assert.equal(r2.actions[0].draft.status, "DRAFT");
    }

    // Unseen variation
    const r3 = await handleBobProjectIntent({ projects, vaultId, message: "Send 18.25 XLM to Maya." });
    assert.equal(r3?.actions[0]?.kind, "review_project_draft");
    if (r3?.actions[0]?.kind === "review_project_draft") {
      assert.equal(r3.actions[0].draft.totalXlm, "18.25");
      assert.equal(r3.actions[0].draft.recipients[0]?.name, "Maya");
    }
  });

  it("Scenario 26: unequal multi-recipient instructions (including unseen variations) calculate exact totals", async () => {
    const { projects, snapshot } = await setup();
    const vaultId = snapshot.vault.id;
    const p = await projects.createProject(vaultId, { name: "Podcast Launch" });
    await projects.recordAllocation(vaultId, p.id, { kind: "INCOME_ALLOCATION", amountXlm: "400" });
    await addVerifiedCollaborator(projects, vaultId, p.id, "Alex");
    await addVerifiedCollaborator(projects, vaultId, p.id, "Sam");
    await addVerifiedCollaborator(projects, vaultId, p.id, "Sarah");
    await addVerifiedCollaborator(projects, vaultId, p.id, "Jordan");
    await addVerifiedCollaborator(projects, vaultId, p.id, "Taylor");

    const r1 = await handleBobProjectIntent({
      projects,
      vaultId,
      message: "Prepare 40 XLM for Alex and 60 XLM for Sam.",
    });
    assert.equal(r1?.actions[0]?.kind, "review_project_draft");
    if (r1?.actions[0]?.kind === "review_project_draft") {
      assert.equal(r1.actions[0].draft.totalXlm, "100");
      assert.equal(r1.actions[0].draft.recipients[0]?.amountXlm, "40");
      assert.equal(r1.actions[0].draft.recipients[1]?.amountXlm, "60");
    }

    const r2 = await handleBobProjectIntent({
      projects,
      vaultId,
      message: "Alex gets 30 XLM, Sarah gets 25 XLM.",
    });
    assert.equal(r2?.actions[0]?.kind, "review_project_draft");
    if (r2?.actions[0]?.kind === "review_project_draft") {
      assert.equal(r2.actions[0].draft.totalXlm, "55");
    }

    // Unseen variation
    const r3 = await handleBobProjectIntent({
      projects,
      vaultId,
      message: "Jordan receives 12.5 XLM and Taylor gets 17.5 XLM",
    });
    assert.equal(r3?.actions[0]?.kind, "review_project_draft");
    if (r3?.actions[0]?.kind === "review_project_draft") {
      assert.equal(r3.actions[0].draft.totalXlm, "30");
    }
  });

  it("Scenario 27: conversational corrections ('Actually make Daniel's payment 55.', 'Remove Sarah.', 'How much is left?')", async () => {
    const { projects, snapshot } = await setup();
    const vaultId = snapshot.vault.id;
    const threadId = "44444444-4444-4444-8444-444444444444";
    const p = await projects.createProject(vaultId, { name: "Live Event" });
    await projects.recordAllocation(vaultId, p.id, { kind: "INCOME_ALLOCATION", amountXlm: "200" });
    await addVerifiedCollaborator(projects, vaultId, p.id, "Daniel");
    await addVerifiedCollaborator(projects, vaultId, p.id, "Sarah");

    await handleBobProjectIntent({
      projects,
      vaultId,
      threadId,
      message: "Daniel gets 45 XLM, Sarah gets 25 XLM.",
    });

    const edit1 = await handleBobProjectIntent({
      projects,
      vaultId,
      threadId,
      message: "Actually make Daniel's payment 55.",
    });
    assert.equal(edit1?.actions[0]?.kind, "review_project_draft");
    if (edit1?.actions[0]?.kind === "review_project_draft") {
      assert.equal(edit1.actions[0].draft.version, 2);
      assert.equal(edit1.actions[0].draft.totalXlm, "80");
    }

    const rem = await handleBobProjectIntent({
      projects,
      vaultId,
      threadId,
      message: "Remove Sarah.",
    });
    assert.equal(rem?.actions[0]?.kind, "review_project_draft");
    if (rem?.actions[0]?.kind === "review_project_draft") {
      assert.equal(rem.actions[0].draft.version, 3);
      assert.equal(rem.actions[0].draft.totalXlm, "55");
      assert.equal(rem.actions[0].draft.recipients.length, 1);
    }

    const left = await handleBobProjectIntent({
      projects,
      vaultId,
      threadId,
      message: "How much is left?",
    });
    assert.match(left?.text || "", /144\.99999 XLM remaining/);
  });

  it("Scenario 28: unsupported or ambiguous instructions reject cleanly without mutating state", async () => {
    const { projects, snapshot } = await setup();
    const vaultId = snapshot.vault.id;
    const p = await projects.createProject(vaultId, { name: "Commercial" });
    await addVerifiedCollaborator(projects, vaultId, p.id, "Alex");

    const r1 = await handleBobProjectIntent({ projects, vaultId, message: "Pay Alex 50 USDC." });
    assert.match(r1?.text || "", /Only native XLM is supported/i);
    const r2 = await handleBobProjectIntent({ projects, vaultId, message: "Prepare 0 XLM for Alex." });
    assert.match(r2?.text || "", /greater than 0 XLM/i);
    assert.equal((await projects.listPayoutDrafts(vaultId)).length, 0);
  });

  it("Scenario 29: unverified recipients are NOT verified by default and block approval until explicitly confirmed", async () => {
    const { projects, snapshot } = await setup();
    const vaultId = snapshot.vault.id;
    const p = await projects.createProject(vaultId, { name: "Lookbook" });
    await projects.recordAllocation(vaultId, p.id, { kind: "INCOME_ALLOCATION", amountXlm: "200" });

    const addr = Keypair.random().publicKey();
    const wrongAddr = Keypair.random().publicKey();
    const col = await projects.addCollaborator(vaultId, p.id, { name: "Nora", stellarAddress: addr });
    assert.equal(col.verified, false);
    assert.equal(col.verifiedAt, null);

    const draft = await projects.createPayoutDraft(vaultId, {
      projectId: p.id,
      recipients: [{ collaboratorId: col.id, name: "Nora", stellarAddress: addr, amountXlm: "50" }],
    });
    assert.equal(draft.canApprove, false);
    assert.deepEqual(draft.unverifiedRecipients, ["Nora"]);
    await assert.rejects(() => projects.approvePayoutDraft(vaultId, draft.id, 1), ProjectFinanceConflictError);

    // Mismatched confirmation address must fail
    await assert.rejects(() => projects.confirmCollaborator(vaultId, p.id, col.id, wrongAddr), /does not match/i);

    // Exact confirmation enables approval
    const confirmed = await projects.confirmCollaborator(vaultId, p.id, col.id, addr);
    assert.equal(confirmed.verified, true);
    assert.ok(confirmed.verifiedAt);

    const approved = await projects.approvePayoutDraft(vaultId, draft.id, 1);
    assert.equal(approved.status, "APPROVED_FOR_SIGNING");
  });

  it("Scenario 30: stale edits and missing expectedVersion are rejected via atomic version checks", async () => {
    const { projects, snapshot } = await setup();
    const vaultId = snapshot.vault.id;
    const p = await projects.createProject(vaultId, { name: "Tour Video" });
    await projects.recordAllocation(vaultId, p.id, { kind: "INCOME_ALLOCATION", amountXlm: "200" });
    const col = await addVerifiedCollaborator(projects, vaultId, p.id, "Zara");

    const d1 = await projects.createPayoutDraft(vaultId, {
      projectId: p.id,
      recipients: [{ collaboratorId: col.id, name: col.name, stellarAddress: col.stellarAddress, amountXlm: "40" }],
    });
    const d2 = await projects.updatePayoutDraft(vaultId, d1.id, {
      expectedVersion: 1,
      recipients: [{ collaboratorId: col.id, name: col.name, stellarAddress: col.stellarAddress, amountXlm: "50" }],
    });
    assert.equal(d2.version, 2);

    // Stale v1 edit must fail with conflict
    await assert.rejects(
      () =>
        projects.updatePayoutDraft(vaultId, d1.id, {
          expectedVersion: 1,
          recipients: [{ collaboratorId: col.id, name: col.name, stellarAddress: col.stellarAddress, amountXlm: "60" }],
        }),
      ProjectFinanceConflictError
    );
    // Stale v1 approval must fail with conflict
    await assert.rejects(() => projects.approvePayoutDraft(vaultId, d1.id, 1), ProjectFinanceConflictError);
  });

  it("Scenario 31: concurrent and duplicate approval requests succeed at most once", async () => {
    const { projects, snapshot } = await setup();
    const vaultId = snapshot.vault.id;
    const p = await projects.createProject(vaultId, { name: "Album Art" });
    await projects.recordAllocation(vaultId, p.id, { kind: "INCOME_ALLOCATION", amountXlm: "200" });
    const col = await addVerifiedCollaborator(projects, vaultId, p.id, "Bola");

    const d1 = await projects.createPayoutDraft(vaultId, {
      projectId: p.id,
      recipients: [{ collaboratorId: col.id, name: col.name, stellarAddress: col.stellarAddress, amountXlm: "80" }],
    });

    const results = await Promise.allSettled([
      projects.approvePayoutDraft(vaultId, d1.id, 1),
      projects.approvePayoutDraft(vaultId, d1.id, 1),
      projects.approvePayoutDraft(vaultId, d1.id, 1),
    ]);
    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 2);
  });

  it("Scenario 32: concurrent conflicting reservations across two drafts prevent over-commitment without double counting", async () => {
    const { projects, snapshot } = await setup();
    const vaultId = snapshot.vault.id;
    const p = await projects.createProject(vaultId, { name: "Shared Pool" });
    await projects.recordAllocation(vaultId, p.id, { kind: "INCOME_ALLOCATION", amountXlm: "100" });
    const col = await addVerifiedCollaborator(projects, vaultId, p.id, "Tunde");

    const draftA = await projects.createPayoutDraft(vaultId, {
      projectId: p.id,
      recipients: [{ collaboratorId: col.id, name: col.name, stellarAddress: col.stellarAddress, amountXlm: "70" }],
    });
    const draftB = await projects.createPayoutDraft(vaultId, {
      projectId: p.id,
      recipients: [{ collaboratorId: col.id, name: col.name, stellarAddress: col.stellarAddress, amountXlm: "60" }],
    });

    const approvedA = await projects.approvePayoutDraft(vaultId, draftA.id, 1);
    // Draft A does not double-count itself when re-hydrated
    assert.equal(approvedA.reservedByOtherDraftsStroops, "0");
    assert.equal(approvedA.projectAvailableXlm, "100");

    // Draft B sees Draft A's 70.00001 XLM reservation -> only 29.99999 XLM left -> blocked!
    const refreshedB = (await projects.getPayoutDraft(vaultId, draftB.id))!;
    assert.equal(refreshedB.canApprove, false);
    assert.equal(refreshedB.projectAvailableXlm, "29.99999");
    await assert.rejects(() => projects.approvePayoutDraft(vaultId, draftB.id, 1), /Insufficient spendable balance/);
  });

  it("Scenario 33: HTTP API rejects client-controlled spendableOverrideXlm and missing expectedVersion", async () => {
    const api = await startTestApiServer({ walletBalanceXlm: "500" });
    try {
      const pRes = await fetch(`${api.baseUrl}/api/vault/${api.vaultId}/projects`, {
        method: "POST",
        headers: api.headers,
        body: JSON.stringify({ name: "API Project" }),
      });
      assert.equal(pRes.status, 201);
      const { project } = (await pRes.json()) as { project: { id: string } };
      const addr = Keypair.random().publicKey();

      // Attempt to inject spendableOverrideXlm on POST /payout-drafts -> 400
      const overrideCreate = await fetch(`${api.baseUrl}/api/vault/${api.vaultId}/payout-drafts`, {
        method: "POST",
        headers: api.headers,
        body: JSON.stringify({
          projectId: project.id,
          spendableOverrideXlm: "999999",
          recipients: [{ name: "Alex", stellarAddress: addr, amountXlm: "50" }],
        }),
      });
      assert.equal(overrideCreate.status, 400);

      // Valid create without override
      const okCreate = await fetch(`${api.baseUrl}/api/vault/${api.vaultId}/payout-drafts`, {
        method: "POST",
        headers: api.headers,
        body: JSON.stringify({
          projectId: project.id,
          recipients: [{ name: "Alex", stellarAddress: addr, amountXlm: "50" }],
        }),
      });
      assert.equal(okCreate.status, 201);
      const { draft } = (await okCreate.json()) as { draft: { id: string } };

      // PATCH without expectedVersion -> 400
      const patchNoVersion = await fetch(`${api.baseUrl}/api/vault/${api.vaultId}/payout-drafts/${draft.id}`, {
        method: "PATCH",
        headers: api.headers,
        body: JSON.stringify({
          recipients: [{ name: "Alex", stellarAddress: addr, amountXlm: "60" }],
        }),
      });
      assert.equal(patchNoVersion.status, 400);

      // APPROVE without version -> 400
      const approveNoVersion = await fetch(`${api.baseUrl}/api/vault/${api.vaultId}/payout-drafts/${draft.id}/approve`, {
        method: "POST",
        headers: api.headers,
        body: JSON.stringify({}),
      });
      assert.equal(approveNoVersion.status, 400);
    } finally {
      await api.close();
    }
  });

  it("Scenario 34: unavailable wallet balance clearly marks estimates and blocks approval", async () => {
    const { projects, snapshot } = await setup({ walletBalanceProvider: async () => null });
    const vaultId = snapshot.vault.id;
    const p = await projects.createProject(vaultId, { name: "Offline Check" });
    await projects.recordAllocation(vaultId, p.id, { kind: "INCOME_ALLOCATION", amountXlm: "200" });
    const col = await addVerifiedCollaborator(projects, vaultId, p.id, "Kola");

    const draft = await projects.createPayoutDraft(vaultId, {
      projectId: p.id,
      recipients: [{ collaboratorId: col.id, name: col.name, stellarAddress: col.stellarAddress, amountXlm: "50" }],
    });
    assert.equal(draft.walletBalanceVerified, false);
    assert.equal(draft.walletSpendableStroops, null);
    assert.equal(draft.canApprove, false);
    assert.match(draft.approvalBlockedReason || "", /estimate/i);
    await assert.rejects(() => projects.approvePayoutDraft(vaultId, draft.id, 1), /unavailable/i);
  });

  it("Scenario 35: wallet availability lower than project allocation caps spendable and blocks approval", async () => {
    // Wallet total = 81 XLM -> after 1 XLM minimum reserve, spendable = 80 XLM
    const { projects, snapshot } = await setup({
      walletBalanceProvider: async () => ({ totalStroops: parseXlmToStroops("81") }),
    });
    const vaultId = snapshot.vault.id;
    const p = await projects.createProject(vaultId, { name: "Big Budget Low Wallet" });
    await projects.recordAllocation(vaultId, p.id, { kind: "INCOME_ALLOCATION", amountXlm: "500" });
    const col = await addVerifiedCollaborator(projects, vaultId, p.id, "Femi");

    const draft = await projects.createPayoutDraft(vaultId, {
      projectId: p.id,
      recipients: [{ collaboratorId: col.id, name: col.name, stellarAddress: col.stellarAddress, amountXlm: "100" }],
    });
    assert.equal(draft.projectAvailableXlm, "500");
    assert.equal(draft.walletSpendableXlm, "80");
    assert.equal(draft.spendableXlm, "80");
    assert.equal(draft.canApprove, false);
    await assert.rejects(() => projects.approvePayoutDraft(vaultId, draft.id, 1), /Insufficient spendable balance/);
  });

  it("Scenario 36: project allocation limit lower than wallet balance caps spendable and blocks approval", async () => {
    const { projects, snapshot } = await setup({
      walletBalanceProvider: async () => ({ totalStroops: parseXlmToStroops("5000") }),
    });
    const vaultId = snapshot.vault.id;
    const p = await projects.createProject(vaultId, { name: "Small Project Cap" });
    await projects.recordAllocation(vaultId, p.id, { kind: "INCOME_ALLOCATION", amountXlm: "60" });
    const col = await addVerifiedCollaborator(projects, vaultId, p.id, "Dami");

    const draft = await projects.createPayoutDraft(vaultId, {
      projectId: p.id,
      recipients: [{ collaboratorId: col.id, name: col.name, stellarAddress: col.stellarAddress, amountXlm: "75" }],
    });
    assert.equal(draft.projectAvailableXlm, "60");
    assert.equal(draft.spendableXlm, "60");
    assert.equal(draft.canApprove, false);
    await assert.rejects(() => projects.approvePayoutDraft(vaultId, draft.id, 1), /Insufficient spendable balance/);
  });

  it("Scenario 37: Temporary Chat HTTP API path blocks preference persistence and prevents inheriting active project context", async () => {
    const api = await startTestApiServer({ walletBalanceXlm: "500" });
    try {
      const threadId = "55555555-5555-4555-8555-555555555555";
      // Create two projects and bind threadId to Project One
      const p1Res = await fetch(`${api.baseUrl}/api/vault/${api.vaultId}/chat`, {
        method: "POST",
        headers: api.headers,
        body: JSON.stringify({ threadId, message: "Create a project called Project One." }),
      });
      assert.equal(p1Res.status, 200);
      await fetch(`${api.baseUrl}/api/vault/${api.vaultId}/projects`, {
        method: "POST",
        headers: api.headers,
        body: JSON.stringify({ name: "Project Two" }),
      });

      // Temporary chat with same threadId must NOT persist preferences
      const prefRes = await fetch(`${api.baseUrl}/api/vault/${api.vaultId}/chat`, {
        method: "POST",
        headers: api.headers,
        body: JSON.stringify({
          threadId,
          temporaryChat: true,
          message: "Remember I prefer concise bullet replies",
        }),
      });
      assert.equal(prefRes.status, 200);
      const prefBody = (await prefRes.json()) as { text: string };
      assert.match(prefBody.text, /Temporary Chat is active/i);

      const listPrefs = await fetch(`${api.baseUrl}/api/vault/${api.vaultId}/preferences`, { headers: api.headers });
      const { preferences } = (await listPrefs.json()) as { preferences: unknown[] };
      assert.equal(preferences.length, 0);

      // Temporary chat must NOT inherit Project One from persisted threadId -> must ask which project!
      const tempProjectQuery = await fetch(`${api.baseUrl}/api/vault/${api.vaultId}/chat`, {
        method: "POST",
        headers: api.headers,
        body: JSON.stringify({
          threadId,
          temporaryChat: true,
          message: "How much is left?",
        }),
      });
      assert.equal(tempProjectQuery.status, 200);
      const tempBody = (await tempProjectQuery.json()) as { text: string };
      assert.match(tempBody.text, /Which project do you mean/i);
    } finally {
      await api.close();
    }
  });

  it("Scenario 38: HTTP API end-to-end confirmation, approval, and persistence across server restart (browser refresh)", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "payeven-p2a1-http-"));
    const dbFile = path.join(tmpDir, "http-persist.sqlite");
    try {
      const api1 = await startTestApiServer({ dbPath: dbFile, walletBalanceXlm: "1000" });
      const vaultId = api1.vaultId;
      const headers = api1.headers;

      const pRes = await fetch(`${api1.baseUrl}/api/vault/${vaultId}/projects`, {
        method: "POST",
        headers,
        body: JSON.stringify({ name: "Refresh Film" }),
      });
      const { project } = (await pRes.json()) as { project: { id: string } };
      await fetch(`${api1.baseUrl}/api/vault/${vaultId}/projects/${project.id}/allocations`, {
        method: "POST",
        headers,
        body: JSON.stringify({ kind: "INCOME_ALLOCATION", amountXlm: "300" }),
      });

      const addr = Keypair.random().publicKey();
      const colRes = await fetch(`${api1.baseUrl}/api/vault/${vaultId}/projects/${project.id}/collaborators`, {
        method: "POST",
        headers,
        body: JSON.stringify({ name: "Tobi", stellarAddress: addr }),
      });
      assert.equal(colRes.status, 201);
      const { collaborator } = (await colRes.json()) as { collaborator: { id: string; verified: boolean } };
      assert.equal(collaborator.verified, false);

      // Confirm collaborator explicitly
      const confirmRes = await fetch(
        `${api1.baseUrl}/api/vault/${vaultId}/projects/${project.id}/collaborators/${collaborator.id}/confirm`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({ stellarAddress: addr }),
        }
      );
      assert.equal(confirmRes.status, 200);

      // Draft & approve
      const dRes = await fetch(`${api1.baseUrl}/api/vault/${vaultId}/payout-drafts`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          projectId: project.id,
          recipients: [{ collaboratorId: collaborator.id, name: "Tobi", stellarAddress: addr, amountXlm: "75" }],
        }),
      });
      const { draft } = (await dRes.json()) as { draft: { id: string; version: number } };
      const appRes = await fetch(`${api1.baseUrl}/api/vault/${vaultId}/payout-drafts/${draft.id}/approve`, {
        method: "POST",
        headers,
        body: JSON.stringify({ expectedVersion: draft.version }),
      });
      assert.equal(appRes.status, 200);
      const { draft: approved } = (await appRes.json()) as { draft: { status: string; approvalHash: string } };
      assert.equal(approved.status, "APPROVED_FOR_SIGNING");
      assert.ok(approved.approvalHash);

      await api1.close();

      // Reopen DB fresh to verify full persistence across restart/refresh
      const db2 = new PayFairDatabase(dbFile);
      const p2 = new ProjectFinanceService(db2, async () => ({ totalStroops: parseXlmToStroops("1000") }));
      const reloaded = await p2.getPayoutDraft(vaultId, draft.id);
      assert.equal(reloaded?.status, "APPROVED_FOR_SIGNING");
      assert.equal(reloaded?.approvalHash, approved.approvalHash);
      assert.equal(reloaded?.recipients[0]?.verified, true);
      await db2.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe("Phase 2A.2 — 16 Edge-Case Scenarios (Pending Requests, Thread Isolation, Legacy Verification)", () => {
  it("Scenario 39: preserves pending payout draft when Bob asks which project and resumes on 'Wedding.' without repetition", async () => {
    const { projects, snapshot } = await setup();
    const vaultId = snapshot.vault.id;
    const threadId = "66666666-6666-4666-8666-666666666661";

    const wedding = await projects.createProject(vaultId, { name: "Wedding" });
    const music = await projects.createProject(vaultId, { name: "Music" });
    await projects.recordAllocation(vaultId, wedding.id, { kind: "INCOME_ALLOCATION", amountXlm: "100" });
    await projects.recordAllocation(vaultId, music.id, { kind: "INCOME_ALLOCATION", amountXlm: "100" });

    const weddingAlexAddr = Keypair.random().publicKey();
    const musicAlexAddr = Keypair.random().publicKey();
    await addVerifiedCollaborator(projects, vaultId, wedding.id, "Alex", weddingAlexAddr);
    await addVerifiedCollaborator(projects, vaultId, music.id, "Alex", musicAlexAddr);

    const ask = await handleBobProjectIntent({
      projects,
      vaultId,
      threadId,
      message: "Draft 10 XLM for Alex.",
    });
    assert.match(ask?.text || "", /Which project do you mean/i);
    assert.deepEqual(ask?.actions, []);
    assert.equal((await projects.listPayoutDrafts(vaultId)).length, 0);

    const resumed = await handleBobProjectIntent({
      projects,
      vaultId,
      threadId,
      message: "Wedding.",
    });
    assert.equal(resumed?.actions[0]?.kind, "review_project_draft");
    if (resumed?.actions[0]?.kind === "review_project_draft") {
      assert.equal(resumed.actions[0].draft.projectId, wedding.id);
      assert.equal(resumed.actions[0].draft.totalXlm, "10");
      assert.equal(resumed.actions[0].draft.status, "DRAFT");
      assert.equal(resumed.actions[0].draft.recipients[0]?.stellarAddress, weddingAlexAddr);
    }
    const ctxAfter = await projects.getThreadContext(vaultId, threadId);
    assert.equal(ctxAfter.pendingRequest, null);
  });

  it("Scenario 40: resumes unequal multi-recipient pending draft using unambiguous partial project name", async () => {
    const { projects, snapshot } = await setup();
    const vaultId = snapshot.vault.id;
    const threadId = "66666666-6666-4666-8666-666666666662";

    const wedding = await projects.createProject(vaultId, { name: "Wedding Shoot" });
    const music = await projects.createProject(vaultId, { name: "Music Video" });
    await projects.recordAllocation(vaultId, music.id, { kind: "INCOME_ALLOCATION", amountXlm: "200" });
    await addVerifiedCollaborator(projects, vaultId, wedding.id, "Alex");
    await addVerifiedCollaborator(projects, vaultId, music.id, "Alex");
    await addVerifiedCollaborator(projects, vaultId, music.id, "Sam");

    const ask = await handleBobProjectIntent({
      projects,
      vaultId,
      threadId,
      message: "Prepare 30 XLM for Alex and 45 XLM for Sam.",
    });
    assert.match(ask?.text || "", /Which project/i);

    const resumed = await handleBobProjectIntent({
      projects,
      vaultId,
      threadId,
      message: "Music",
    });
    assert.equal(resumed?.actions[0]?.kind, "review_project_draft");
    if (resumed?.actions[0]?.kind === "review_project_draft") {
      assert.equal(resumed.actions[0].draft.projectId, music.id);
      assert.equal(resumed.actions[0].draft.totalXlm, "75");
      assert.equal(resumed.actions[0].draft.recipients.length, 2);
    }
  });

  it("Scenario 41: cancelling a pending project request clears context and prevents accidental resurrection", async () => {
    const { projects, snapshot } = await setup();
    const vaultId = snapshot.vault.id;
    const threadId = "66666666-6666-4666-8666-666666666663";

    const p1 = await projects.createProject(vaultId, { name: "Wedding" });
    await projects.createProject(vaultId, { name: "Music" });
    await addVerifiedCollaborator(projects, vaultId, p1.id, "Alex");

    await handleBobProjectIntent({ projects, vaultId, threadId, message: "Draft 10 XLM for Alex." });
    const cancelled = await handleBobProjectIntent({ projects, vaultId, threadId, message: "Never mind." });
    assert.match(cancelled?.text || "", /Cancelled the pending request/i);
    assert.deepEqual(cancelled?.actions, []);

    // Subsequent bare project name must NOT resurrect the cancelled request
    const later = await handleBobProjectIntent({ projects, vaultId, threadId, message: "Wedding" });
    assert.equal(later, null);
    assert.equal((await projects.listPayoutDrafts(vaultId)).length, 0);
  });

  it("Scenario 42: unrelated reply safely clears pending request without creating a draft", async () => {
    const { projects, snapshot } = await setup();
    const vaultId = snapshot.vault.id;
    const threadId = "66666666-6666-4666-8666-666666666664";

    const p1 = await projects.createProject(vaultId, { name: "Wedding" });
    await projects.createProject(vaultId, { name: "Music" });
    await addVerifiedCollaborator(projects, vaultId, p1.id, "Alex");

    await handleBobProjectIntent({ projects, vaultId, threadId, message: "Draft 10 XLM for Alex." });
    // Unrelated question falls through (returns null from project intent) and clears pendingRequest
    const unrelated = await handleBobProjectIntent({ projects, vaultId, threadId, message: "What is APY?" });
    assert.equal(unrelated, null);
    const ctx = await projects.getThreadContext(vaultId, threadId);
    assert.equal(ctx.pendingRequest, null);
    assert.equal((await projects.listPayoutDrafts(vaultId)).length, 0);
  });

  it("Scenario 43: expired pending request refuses stale resumption and creates zero drafts", async () => {
    const { projects, snapshot } = await setup();
    const vaultId = snapshot.vault.id;
    const threadId = "66666666-6666-4666-8666-666666666665";

    const p1 = await projects.createProject(vaultId, { name: "Wedding" });
    await projects.createProject(vaultId, { name: "Music" });
    await addVerifiedCollaborator(projects, vaultId, p1.id, "Alex");

    const t0 = Date.parse("2026-12-23T12:00:00.000Z");
    await handleBobProjectIntent({
      projects,
      vaultId,
      threadId,
      message: "Draft 10 XLM for Alex.",
      nowMs: t0,
    });

    // 15 minutes later (> 10 min TTL)
    const expiredReply = await handleBobProjectIntent({
      projects,
      vaultId,
      threadId,
      message: "Wedding",
      nowMs: t0 + 15 * 60 * 1000,
    });
    assert.match(expiredReply?.text || "", /expired/i);
    assert.deepEqual(expiredReply?.actions, []);
    assert.equal((await projects.listPayoutDrafts(vaultId)).length, 0);
  });

  it("Scenario 44: ambiguous project reply ('Wedding' matching two wedding projects) re-prompts until exact project given", async () => {
    const { projects, snapshot } = await setup();
    const vaultId = snapshot.vault.id;
    const threadId = "66666666-6666-4666-8666-666666666666";

    const p1 = await projects.createProject(vaultId, { name: "Wedding Shoot" });
    const p2 = await projects.createProject(vaultId, { name: "Wedding Reception" });
    await projects.recordAllocation(vaultId, p2.id, { kind: "INCOME_ALLOCATION", amountXlm: "100" });
    await addVerifiedCollaborator(projects, vaultId, p1.id, "Alex");
    await addVerifiedCollaborator(projects, vaultId, p2.id, "Alex");

    await handleBobProjectIntent({ projects, vaultId, threadId, message: "Draft 10 XLM for Alex." });
    const stillAmbig = await handleBobProjectIntent({ projects, vaultId, threadId, message: "Wedding" });
    assert.match(stillAmbig?.text || "", /more than one project/i);
    assert.deepEqual(stillAmbig?.actions, []);
    assert.equal((await projects.listPayoutDrafts(vaultId)).length, 0);

    const exact = await handleBobProjectIntent({ projects, vaultId, threadId, message: "Wedding Reception" });
    assert.equal(exact?.actions[0]?.kind, "review_project_draft");
    if (exact?.actions[0]?.kind === "review_project_draft") {
      assert.equal(exact.actions[0].draft.projectId, p2.id);
    }
  });

  it("Scenario 45: resumes pending savings draft and pending hypothetical estimate after project clarification", async () => {
    const { projects, snapshot } = await setup();
    const vaultId = snapshot.vault.id;
    const threadSavings = "66666666-6666-4666-8666-666666666667";
    const threadHypo = "66666666-6666-4666-8666-666666666668";

    const p1 = await projects.createProject(vaultId, { name: "Wedding" });
    const p2 = await projects.createProject(vaultId, { name: "Music" });
    await projects.recordAllocation(vaultId, p1.id, { kind: "INCOME_ALLOCATION", amountXlm: "500" });
    await projects.recordAllocation(vaultId, p2.id, { kind: "INCOME_ALLOCATION", amountXlm: "200" });

    // Savings draft disambiguation
    const askSav = await handleBobProjectIntent({
      projects,
      vaultId,
      threadId: threadSavings,
      message: "Suggest setting aside 10% for savings",
    });
    assert.match(askSav?.text || "", /Which project/i);
    const resSav = await handleBobProjectIntent({
      projects,
      vaultId,
      threadId: threadSavings,
      message: "Wedding",
    });
    assert.match(resSav?.text || "", /50 XLM/);
    assert.equal((await projects.getProject(vaultId, p1.id))!.availableXlm, "500");

    // Hypothetical estimate disambiguation
    const askHypo = await handleBobProjectIntent({
      projects,
      vaultId,
      threadId: threadHypo,
      message: "What would happen if I paid Alex 50 XLM?",
    });
    assert.match(askHypo?.text || "", /Which project/i);
    const resHypo = await handleBobProjectIntent({
      projects,
      vaultId,
      threadId: threadHypo,
      message: "Music",
    });
    assert.match(resHypo?.text || "", /Read-only estimate for Music/i);
    assert.match(resHypo?.text || "", /149\.99999 XLM remaining/);
    assert.equal((await projects.listPayoutDrafts(vaultId)).length, 0);
  });

  it("Scenario 46: strict cross-conversation draft isolation prevents Thread B from editing, removing, cancelling, or reading Thread A's sole active draft", async () => {
    const { projects, snapshot } = await setup();
    const vaultId = snapshot.vault.id;
    const threadA = "77777777-7777-4777-8777-777777777771";
    const threadB = "77777777-7777-4777-8777-777777777772";

    const p = await projects.createProject(vaultId, { name: "Solo Shoot" });
    await projects.recordAllocation(vaultId, p.id, { kind: "INCOME_ALLOCATION", amountXlm: "300" });
    await addVerifiedCollaborator(projects, vaultId, p.id, "Alex");
    await addVerifiedCollaborator(projects, vaultId, p.id, "Sam");

    // Thread A creates the ONLY active draft in the entire account
    const createdA = await handleBobProjectIntent({
      projects,
      vaultId,
      threadId: threadA,
      message: "Draft 50 XLM each for Alex and Sam.",
    });
    assert.equal(createdA?.actions[0]?.kind, "review_project_draft");
    const draftId = createdA?.actions[0]?.kind === "review_project_draft" ? createdA.actions[0].draft.id : "";

    // Thread B (new conversation) MUST NOT inherit or mutate Thread A's draft
    const editB = await handleBobProjectIntent({ projects, vaultId, threadId: threadB, message: "Actually change Alex to 99." });
    assert.match(editB?.text || "", /no active payout draft in this conversation/i);
    assert.deepEqual(editB?.actions, []);

    const remB = await handleBobProjectIntent({ projects, vaultId, threadId: threadB, message: "Remove Sam." });
    assert.match(remB?.text || "", /no active payout draft in this conversation/i);

    const cancelB = await handleBobProjectIntent({ projects, vaultId, threadId: threadB, message: "Cancel that payment." });
    assert.match(cancelB?.text || "", /no active payout draft in this conversation/i);

    const totalB = await handleBobProjectIntent({ projects, vaultId, threadId: threadB, message: "How much is that altogether?" });
    assert.match(totalB?.text || "", /no active payout draft in this conversation/i);

    // Thread A's draft must be 100% untouched (still v1, DRAFT, 100 XLM, 2 recipients)
    const untouched = (await projects.getPayoutDraft(vaultId, draftId))!;
    assert.equal(untouched.version, 1);
    assert.equal(untouched.status, "DRAFT");
    assert.equal(untouched.totalXlm, "100");
    assert.equal(untouched.recipients.length, 2);
  });

  it("Scenario 47: HTTP API cross-tab draft isolation (Tab 1 vs Tab 2 separate threadIds)", async () => {
    const api = await startTestApiServer({ walletBalanceXlm: "500" });
    try {
      const tab1Thread = "88888888-8888-4888-8888-888888888881";
      const tab2Thread = "88888888-8888-4888-8888-888888888882";

      const pRes = await fetch(`${api.baseUrl}/api/vault/${api.vaultId}/projects`, {
        method: "POST",
        headers: api.headers,
        body: JSON.stringify({ name: "Tab Film" }),
      });
      const { project } = (await pRes.json()) as { project: { id: string } };
      await fetch(`${api.baseUrl}/api/vault/${api.vaultId}/projects/${project.id}/allocations`, {
        method: "POST",
        headers: api.headers,
        body: JSON.stringify({ kind: "INCOME_ALLOCATION", amountXlm: "200" }),
      });
      const addr = Keypair.random().publicKey();
      const cRes = await fetch(`${api.baseUrl}/api/vault/${api.vaultId}/projects/${project.id}/collaborators`, {
        method: "POST",
        headers: api.headers,
        body: JSON.stringify({ name: "Alex", stellarAddress: addr }),
      });
      const { collaborator } = (await cRes.json()) as { collaborator: { id: string } };
      await fetch(`${api.baseUrl}/api/vault/${api.vaultId}/projects/${project.id}/collaborators/${collaborator.id}/confirm`, {
        method: "POST",
        headers: api.headers,
        body: JSON.stringify({ stellarAddress: addr }),
      });

      // Tab 1 drafts 50 XLM for Alex
      const d1Res = await fetch(`${api.baseUrl}/api/vault/${api.vaultId}/chat`, {
        method: "POST",
        headers: api.headers,
        body: JSON.stringify({ threadId: tab1Thread, message: "Draft 50 XLM for Alex." }),
      });
      const d1Body = (await d1Res.json()) as { actions: Array<{ kind: string; draft?: { id: string } }> };
      const draftId = d1Body.actions[0]?.draft?.id;
      assert.ok(draftId);

      // Tab 2 tries to cancel Tab 1's draft -> blocked
      const tab2Cancel = await fetch(`${api.baseUrl}/api/vault/${api.vaultId}/chat`, {
        method: "POST",
        headers: api.headers,
        body: JSON.stringify({ threadId: tab2Thread, message: "Cancel that payment." }),
      });
      const tab2Body = (await tab2Cancel.json()) as { text: string };
      assert.match(tab2Body.text, /no active payout draft in this conversation/i);

      // Verify Tab 1's draft is still active & unedited
      const checkRes = await fetch(`${api.baseUrl}/api/vault/${api.vaultId}/payout-drafts/${draftId}`, {
        headers: api.headers,
      });
      const { draft } = (await checkRes.json()) as { draft: { status: string; version: number } };
      assert.equal(draft.status, "DRAFT");
      assert.equal(draft.version, 1);
    } finally {
      await api.close();
    }
  });

  it("Scenario 48: separate threads working on different projects keep independent active drafts and project context", async () => {
    const { projects, snapshot } = await setup();
    const vaultId = snapshot.vault.id;
    const threadWedding = "99999999-9999-4999-8999-999999999991";
    const threadBrand = "99999999-9999-4999-8999-999999999992";

    const wedding = await projects.createProject(vaultId, { name: "Wedding Shoot" });
    const brand = await projects.createProject(vaultId, { name: "Brand Film" });
    await projects.recordAllocation(vaultId, wedding.id, { kind: "INCOME_ALLOCATION", amountXlm: "200" });
    await projects.recordAllocation(vaultId, brand.id, { kind: "INCOME_ALLOCATION", amountXlm: "300" });
    await addVerifiedCollaborator(projects, vaultId, wedding.id, "Alex");
    await addVerifiedCollaborator(projects, vaultId, brand.id, "Alex");

    await handleBobProjectIntent({ projects, vaultId, threadId: threadWedding, message: "Draft 25 XLM for Alex from Wedding Shoot." });
    await handleBobProjectIntent({ projects, vaultId, threadId: threadBrand, message: "Draft 80 XLM for Alex from Brand Film." });

    // Edit in Brand thread must ONLY affect Brand Film's draft
    const editBrand = await handleBobProjectIntent({ projects, vaultId, threadId: threadBrand, message: "Actually change Alex to 90." });
    assert.equal(editBrand?.actions[0]?.kind, "review_project_draft");
    if (editBrand?.actions[0]?.kind === "review_project_draft") {
      assert.equal(editBrand.actions[0].draft.projectId, brand.id);
      assert.equal(editBrand.actions[0].draft.totalXlm, "90");
    }

    // Wedding thread's draft remains 25 XLM
    const weddingTotal = await handleBobProjectIntent({ projects, vaultId, threadId: threadWedding, message: "How much is that altogether?" });
    assert.match(weddingTotal?.text || "", /Wedding Shoot draft totals 25 XLM/);
  });

  it("Scenario 49: explicit project switching clears prior project's active draft from thread context", async () => {
    const { projects, snapshot } = await setup();
    const vaultId = snapshot.vault.id;
    const threadId = "99999999-9999-4999-8999-999999999993";

    const p1 = await projects.createProject(vaultId, { name: "Wedding Shoot" });
    const p2 = await projects.createProject(vaultId, { name: "Brand Film" });
    await projects.recordAllocation(vaultId, p1.id, { kind: "INCOME_ALLOCATION", amountXlm: "200" });
    await addVerifiedCollaborator(projects, vaultId, p1.id, "Alex");

    await handleBobProjectIntent({ projects, vaultId, threadId, message: "Draft 20 XLM for Alex from Wedding Shoot." });
    const sw = await handleBobProjectIntent({ projects, vaultId, threadId, message: "Switch to project Brand Film" });
    assert.match(sw?.text || "", /Switched this conversation to "Brand Film"/);

    // Editing now must NOT edit Wedding Shoot's draft
    const editAfterSwitch = await handleBobProjectIntent({ projects, vaultId, threadId, message: "Actually change Alex to 50." });
    assert.match(editAfterSwitch?.text || "", /no active payout draft in this conversation/i);
  });

  it("Scenario 50: legacy recipient migration converts verified=1 with verified_at=NULL to unconfirmed on DB open", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "payeven-p2a2-legacy-"));
    const dbFile = path.join(tmpDir, "legacy.sqlite");
    try {
      const { db: db1, projects: p1, snapshot } = await setup({ dbPath: dbFile });
      const vaultId = snapshot.vault.id;
      const proj = await p1.createProject(vaultId, { name: "Legacy Project" });
      await p1.recordAllocation(vaultId, proj.id, { kind: "INCOME_ALLOCATION", amountXlm: "200" });
      const addr = Keypair.random().publicKey();
      const col = await p1.addCollaborator(vaultId, proj.id, { name: "Legacy Alex", stellarAddress: addr });

      // Simulate legacy Phase 2A database row: verified = 1, verified_at = NULL
      await db1.db
        .prepare("UPDATE project_collaborators SET verified = 1, verified_at = NULL WHERE id = ?")
        .run(col.id);
      await db1.close();

      // Reopen DB -> migration runs and resets verified = 0 where verified_at IS NULL
      const db2 = new PayFairDatabase(dbFile);
      const rawRow = await db2.db
        .prepare("SELECT verified, verified_at FROM project_collaborators WHERE id = ?")
        .get(col.id);
      assert.equal(Number(rawRow?.verified), 0);
      assert.equal(rawRow?.verified_at, null);

      const p2 = new ProjectFinanceService(db2, async () => ({ totalStroops: parseXlmToStroops("500") }));
      const draft = await p2.createPayoutDraft(vaultId, {
        projectId: proj.id,
        recipients: [{ collaboratorId: col.id, name: "Legacy Alex", stellarAddress: addr, amountXlm: "50" }],
      });
      assert.equal(draft.canApprove, false);
      assert.deepEqual(draft.unverifiedRecipients, ["Legacy Alex"]);
      await assert.rejects(() => p2.approvePayoutDraft(vaultId, draft.id, 1), ProjectFinanceConflictError);
      await db2.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("Scenario 51: runtime guard rejects approval even if a row has verified=1 and verified_at=NULL without reopening DB", async () => {
    const { db, projects, snapshot } = await setup();
    const vaultId = snapshot.vault.id;
    const proj = await projects.createProject(vaultId, { name: "Runtime Guard" });
    await projects.recordAllocation(vaultId, proj.id, { kind: "INCOME_ALLOCATION", amountXlm: "200" });
    const addr = Keypair.random().publicKey();
    const col = await projects.addCollaborator(vaultId, proj.id, { name: "Unrecorded", stellarAddress: addr });

    // Tamper directly in-memory to simulate an unmigrated row
    await db.db.prepare("UPDATE project_collaborators SET verified = 1, verified_at = NULL WHERE id = ?").run(col.id);

    const listed = await projects.listCollaborators(vaultId, proj.id);
    assert.equal(listed[0]?.verified, false);

    const draft = await projects.createPayoutDraft(vaultId, {
      projectId: proj.id,
      recipients: [{ collaboratorId: col.id, name: "Unrecorded", stellarAddress: addr, amountXlm: "30" }],
    });
    assert.equal(draft.canApprove, false);
    await assert.rejects(() => projects.approvePayoutDraft(vaultId, draft.id, 1), ProjectFinanceConflictError);
  });

  it("Scenario 52: changing a collaborator address invalidates confirmation and existing draft approvals", async () => {
    const { projects, snapshot } = await setup();
    const vaultId = snapshot.vault.id;
    const proj = await projects.createProject(vaultId, { name: "Address Rotation" });
    await projects.recordAllocation(vaultId, proj.id, { kind: "INCOME_ALLOCATION", amountXlm: "200" });

    const addr1 = Keypair.random().publicKey();
    const addr2 = Keypair.random().publicKey();
    const col = await addVerifiedCollaborator(projects, vaultId, proj.id, "Kemi", addr1);
    assert.equal(col.verified, true);
    assert.ok(col.verifiedAt);

    const draft = await projects.createPayoutDraft(vaultId, {
      projectId: proj.id,
      recipients: [{ collaboratorId: col.id, name: "Kemi", stellarAddress: addr1, amountXlm: "60" }],
    });
    const approved = await projects.approvePayoutDraft(vaultId, draft.id, 1);
    assert.equal(approved.status, "APPROVED_FOR_SIGNING");
    assert.ok(approved.approvalHash);

    // Update Kemi's Stellar address -> must clear verification & invalidate approved draft
    const res = await projects.updateCollaboratorAddress(vaultId, proj.id, col.id, addr2);
    assert.equal(res.collaborator.verified, false);
    assert.equal(res.collaborator.verifiedAt, null);
    assert.equal(res.collaborator.stellarAddress, addr2);
    assert.deepEqual(res.invalidatedDraftIds, [draft.id]);

    const afterDraft = (await projects.getPayoutDraft(vaultId, draft.id))!;
    assert.equal(afterDraft.status, "DRAFT");
    assert.equal(afterDraft.version, 2);
    assert.equal(afterDraft.approvalHash, null);
    assert.equal(afterDraft.canApprove, false);
    assert.deepEqual(afterDraft.unverifiedRecipients, ["Kemi"]);

    // Re-approval blocked while unverified and address mismatched
    await assert.rejects(() => projects.approvePayoutDraft(vaultId, draft.id, 2), ProjectFinanceConflictError);
  });

  it("Scenario 53: HTTP API PATCH collaborator address invalidates confirmation and blocks approval until re-confirmed and draft updated", async () => {
    const api = await startTestApiServer({ walletBalanceXlm: "500" });
    try {
      const pRes = await fetch(`${api.baseUrl}/api/vault/${api.vaultId}/projects`, {
        method: "POST",
        headers: api.headers,
        body: JSON.stringify({ name: "API Addr Change" }),
      });
      const { project } = (await pRes.json()) as { project: { id: string } };
      await fetch(`${api.baseUrl}/api/vault/${api.vaultId}/projects/${project.id}/allocations`, {
        method: "POST",
        headers: api.headers,
        body: JSON.stringify({ kind: "INCOME_ALLOCATION", amountXlm: "200" }),
      });
      const addr1 = Keypair.random().publicKey();
      const addr2 = Keypair.random().publicKey();
      const cRes = await fetch(`${api.baseUrl}/api/vault/${api.vaultId}/projects/${project.id}/collaborators`, {
        method: "POST",
        headers: api.headers,
        body: JSON.stringify({ name: "Sade", stellarAddress: addr1 }),
      });
      const { collaborator } = (await cRes.json()) as { collaborator: { id: string } };
      await fetch(`${api.baseUrl}/api/vault/${api.vaultId}/projects/${project.id}/collaborators/${collaborator.id}/confirm`, {
        method: "POST",
        headers: api.headers,
        body: JSON.stringify({ stellarAddress: addr1 }),
      });
      const dRes = await fetch(`${api.baseUrl}/api/vault/${api.vaultId}/payout-drafts`, {
        method: "POST",
        headers: api.headers,
        body: JSON.stringify({
          projectId: project.id,
          recipients: [{ collaboratorId: collaborator.id, name: "Sade", stellarAddress: addr1, amountXlm: "40" }],
        }),
      });
      const { draft } = (await dRes.json()) as { draft: { id: string; version: number } };
      const app1 = await fetch(`${api.baseUrl}/api/vault/${api.vaultId}/payout-drafts/${draft.id}/approve`, {
        method: "POST",
        headers: api.headers,
        body: JSON.stringify({ expectedVersion: 1 }),
      });
      assert.equal(app1.status, 200);

      // Change address via PATCH
      const patchCol = await fetch(
        `${api.baseUrl}/api/vault/${api.vaultId}/projects/${project.id}/collaborators/${collaborator.id}`,
        {
          method: "PATCH",
          headers: api.headers,
          body: JSON.stringify({ stellarAddress: addr2 }),
        }
      );
      assert.equal(patchCol.status, 200);
      const patchBody = (await patchCol.json()) as {
        collaborator: { verified: boolean; verifiedAt: string | null };
        invalidatedDraftIds: string[];
      };
      assert.equal(patchBody.collaborator.verified, false);
      assert.equal(patchBody.collaborator.verifiedAt, null);
      assert.deepEqual(patchBody.invalidatedDraftIds, [draft.id]);

      // Approval at v2 must be rejected with 409
      const app2 = await fetch(`${api.baseUrl}/api/vault/${api.vaultId}/payout-drafts/${draft.id}/approve`, {
        method: "POST",
        headers: api.headers,
        body: JSON.stringify({ expectedVersion: 2 }),
      });
      assert.equal(app2.status, 409);
    } finally {
      await api.close();
    }
  });

  it("Scenario 54: pending project disambiguation survives database reopen (browser refresh) and resumes cleanly", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "payeven-p2a2-pending-"));
    const dbFile = path.join(tmpDir, "pending.sqlite");
    try {
      const { db: db1, projects: p1, snapshot } = await setup({ dbPath: dbFile });
      const vaultId = snapshot.vault.id;
      const threadId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

      const wedding = await p1.createProject(vaultId, { name: "Wedding" });
      await p1.createProject(vaultId, { name: "Music" });
      await p1.recordAllocation(vaultId, wedding.id, { kind: "INCOME_ALLOCATION", amountXlm: "100" });
      await addVerifiedCollaborator(p1, vaultId, wedding.id, "Alex");

      const ask = await handleBobProjectIntent({
        projects: p1,
        vaultId,
        threadId,
        message: "Draft 10 XLM for Alex.",
      });
      assert.match(ask?.text || "", /Which project/i);
      await db1.close();

      // Reopen fresh DB (simulating server restart / browser refresh)
      const db2 = new PayFairDatabase(dbFile);
      const p2 = new ProjectFinanceService(db2, async () => ({ totalStroops: parseXlmToStroops("500") }));
      const resumed = await handleBobProjectIntent({
        projects: p2,
        vaultId,
        threadId,
        message: "Wedding.",
      });
      assert.equal(resumed?.actions[0]?.kind, "review_project_draft");
      if (resumed?.actions[0]?.kind === "review_project_draft") {
        assert.equal(resumed.actions[0].draft.projectId, wedding.id);
        assert.equal(resumed.actions[0].draft.totalXlm, "10");
      }
      await db2.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

it("accepts Horizon zero liabilities without permitting zero payouts", () => {
  assert.equal(parseNonNegativeXlmToStroops("0.0000000"), 0n);
  assert.throws(() => parseXlmToStroops("0.0000000"));
});

const splitPrompt = "I received 1,000 XLM for a video production project. Split it between Alex 50%, John 30% and Sarah 20%.";
const reservePrompt = "Actually, reserve 10% for unexpected expenses before splitting the money.";
const recapPrompt = "How much will everyone receive now?";

it("routes the producer split through saved chat without yield actions or mutations", async () => {
  const server = await startTestApiServer();
  try {
    const threadId = crypto.randomUUID();
    const ask = async (message: string, thread = threadId, temporaryChat = false) => {
      const response = await fetch(server.baseUrl + "/api/vault/" + server.vaultId + "/chat", {
        method: "POST", headers: server.headers, body: JSON.stringify({ threadId: thread, message, temporaryChat }),
      });
      assert.equal(response.status, 200);
      const data = await response.json();
      assert.deepEqual(data.actions, []);
      return data.text as string;
    };
    assert.match(await ask(splitPrompt), /Alex: 500 XLM.*John: 300 XLM.*Sarah: 200 XLM/s);
    const revised = await ask(reservePrompt);
    assert.match(revised, /10%.*100 XLM.*900 XLM/);
    assert.doesNotMatch(revised, /Alex|Split of/);
    assert.match(await ask("ok"), /still a preview/);
    assert.equal(await ask("Yes, please"), "Alex: 450 XLM\nJohn: 270 XLM\nSarah: 180 XLM");
    assert.match(await ask("No thanks"), /unchanged/);
    assert.equal(await ask("OK", crypto.randomUUID()), "Got it.");
    assert.equal(await ask(recapPrompt), "Alex: 450 XLM\nJohn: 270 XLM\nSarah: 180 XLM");
    assert.match(await ask("Show me the updated split"), /Alex: 450 XLM.*John: 270 XLM.*Sarah: 180 XLM.*Reserve: 100 XLM/s);
    assert.doesNotMatch(await ask(recapPrompt, crypto.randomUUID()), /450/);
    assert.doesNotMatch(await ask(recapPrompt, threadId, true), /450/);
    assert.match(await ask("Reserve 10%"), /already 10%/);
    const blocked = await ask("Prepare the payments for my review, but don't send anything.");
    assert.match(blocked, /^Create a project/);
    assert.doesNotMatch(blocked, /Split of|Alex/);
    await ask("Split 2,000 XLM between David 40%, James 35% and Mary 25%.");
    assert.match(await ask("Reserve 20% for unexpected expenses."), /400 XLM.*1,600 XLM/);
    assert.match(await ask("ok"), /Would you like/);
    assert.match(await ask("no"), /unchanged/);
    assert.equal(await ask("thanks"), "You’re welcome.");
    assert.equal(await ask("Okay, thank you Bob!"), "You’re welcome.");
    assert.equal(await ask("ok"), "Got it.");
    assert.equal(await ask("yes"), "Got it.");
    assert.equal(await ask(recapPrompt), "David: 640 XLM\nJames: 560 XLM\nMary: 400 XLM");
    assert.match(await ask("Reserve 0%"), /removed.*2,000 XLM/);
    assert.match(await ask("Split 100 XLM between Jo 10% and Alex 20%"), /100%/);
    assert.doesNotMatch(await ask(recapPrompt), /450/);
  } finally { await server.close(); }
});

it("retains a reserve before recipients, splits exact stroops and clears the preview on cancellation", async () => {
  const server = await startTestApiServer();
  try {
    const threadId = crypto.randomUUID();
    const ask = async (message: string, thread = threadId) => {
      const response = await fetch(server.baseUrl + "/api/vault/" + server.vaultId + "/chat", {
        method:"POST", headers:server.headers, body:JSON.stringify({threadId:thread,message}),
      });
      assert.equal(response.status,200);
      const result = await response.json();
      assert.deepEqual(result.actions,[]);
      return result.text as string;
    };
    assert.match(await ask("I received 1,000 XLM. Reserve 20%."), /200 XLM.*800 XLM/);
    assert.match(await ask("Prepare their payments."), /names and shares/);
    const equal = "Divide the remainder between Alex, John and Sarah equally.";
    assert.doesNotMatch(await ask(equal,crypto.randomUUID()), /266\.666/);
    assert.match(await ask(equal), /Alex: 266\.6666667.*John: 266\.6666667.*Sarah: 266\.6666666/s);
    assert.match(await ask("Actually, give Alex 50%, John 30% and Sarah 20%."), /Alex: 400.*John: 240.*Sarah: 160/s);
    assert.match(await ask("Give Alex 50%, John 20% and Sarah 20%."), /100%/);
    assert.match(await ask("How much will I have left?"), /800 XLM.*200 XLM/);
    assert.match(await ask("Prepare their payments."), /Create a project/);
    assert.match(await ask("Cancel everything."), /Cancelled this split preview/);
    assert.doesNotMatch(await ask("Show my split"), /Alex: 400/);
  } finally { await server.close(); }
});

it("rounds split previews in stroops and requires an explicit project for a review-only draft", async () => {
  const { db, projects, snapshot } = await setup();
  try {
    const vaultId = snapshot.vault.id;
    const threadId = crypto.randomUUID();
    const ask = async (message: string, nowMs = 1000) =>
      handleBobProjectIntent({ projects, vaultId, threadId, message, nowMs });
    assert.match((await ask("Split 0.0000003 XLM between A 50% and B 50%"))!.text, /A: 0.0000002 XLM.*B: 0.0000001 XLM/s);
    assert.match((await ask(recapPrompt, 601001))!.text, /expired/);
    assert.match((await ask("Split 10 XLM between Jo 50% and JO 50%"))!.text, /only once/);
    const project = await projects.createProject(vaultId, { name: "Wedding Shoot" });
    for (const name of ["Alex","John","Sarah"]) await addVerifiedCollaborator(projects,vaultId,project.id,name);
    await projects.recordAllocation(vaultId,project.id,{kind:"INCOME_ALLOCATION",amountXlm:"1000"});
    await ask(splitPrompt);
    await ask(reservePrompt);
    assert.deepEqual((await ask("Prepare the payments for my review."))!.actions, []);
    const result = await ask("Prepare payments for review in Wedding Shoot");
    assert.match(result!.text, /Total: 900 XLM/);
    assert.equal(result!.actions[0].kind, "review_project_draft");
    assert.equal((await projects.listPayoutDrafts(vaultId)).length, 1);
  } finally { await db.close(); }
});

it("handles cash timing and decimal reserve edits without an AI provider", async () => {
  const {db,projects,snapshot}=await setup();
  try {
    const threadId = crypto.randomUUID();
    const ask = async (message: string) => (await handleBobProjectIntent({
      projects, vaultId:snapshot.vault.id, threadId, message,
    }))?.text ?? "";
    assert.match(await ask("Can a project make a profit and still leave me short of cash?"), /unpaid invoice/);
    assert.match(await ask("A client owes me 1,200 XLM next Friday. My crew needs 900 XLM today. I've got 300 XLM. What's the gap?"), /short 600 XLM.*600 XLM left/);
    assert.match(await ask("My team needs 30 XLM and I have 45 XLM. Is it enough?"), /15 XLM left/);
    await ask("Split 900 XLM between Ada 50%, Tobi 30% and Mo 20%.");
    assert.match(await ask("Reserve 12.5% for unexpected expenses."), /112.5 XLM.*787.5 XLM/);
    await ask("Reserve 10%");
    assert.match(await ask("Actually, reserve 12.5% instead."), /112.5 XLM.*787.5 XLM/);
    assert.match(await ask(recapPrompt), /393\.75 XLM.*236\.25 XLM.*157\.5 XLM/s);
    assert.equal(generalEducationPrompt("What is liquidity?")?.startsWith("Explain liquidity"),true);
    assert.equal(generalEducationPrompt("What is liquidity? My balance is 500 XLM"),null);
    assert.equal(generalEducationPrompt("Send 5 XLM to my wallet"),null);
  } finally { await db.close(); }
});

it("creates one review-only XLM batch from exact public addresses with no implicit verification", async () => {
  const {db,projects,snapshot}=await setup();
  try {
    const vaultId=snapshot.vault.id;
    const threadId=crypto.randomUUID();
    const ask=(message:string, temporaryChat=false)=>handleBobProjectIntent({projects,vaultId,threadId,message,temporaryChat});
    const [a,b,c]=Array.from({length:3},()=>Keypair.random().publicKey());
    const each="Send 5 XLM each to "+a+" and "+b;
    assert.match((await ask(each))!.text,/Create a project/);
    const project=await projects.createProject(vaultId,{name:"Short Film"});
    await projects.recordAllocation(vaultId,project.id,{kind:"INCOME_ALLOCATION",amountXlm:"100"});
    for (const message of [
      "Send 4 XLM each to "+a+" and "+a,
      each.slice(0,-1)+"0", "Send 0 XLM to "+a, "Send 2 USDC to "+b,
      "Send 1 XLM to "+a+" and "+b,
      "Don't send 15 XLM to "+a,
    ]) assert.deepEqual((await ask(message+" for Short Film"))!.actions,[]);
    assert.deepEqual((await ask(each+" for Short Film",true))!.actions,[]);
    assert.equal((await projects.listPayoutDrafts(vaultId)).length,0);
    assert.equal((await projects.listCollaborators(vaultId,project.id)).length,0);
    assert.match((await ask("Send 1,000 XLM to "+a+", 2 XLM to "+b))!.text,/1,002 XLM/);
    assert.match((await ask("cancel"))!.text,/Cancelled/);
    assert.equal((await projects.listPayoutDrafts(vaultId)).length,0);
    assert.match((await ask(each))!.text,/10 XLM.*Which project/);
    assert.equal((await ask("Short Film"))!.actions[0].kind,"review_project_draft");
    const [first]=await projects.listPayoutDrafts(vaultId);
    assert.equal(first.status,"DRAFT");
    assert.equal(first.canApprove,false);
    assert.deepEqual(first.recipients.map(r=>[r.stellarAddress,r.amountXlm,r.verified]),[[a,"5",false],[b,"5",false]]);
    const crew=await projects.listCollaborators(vaultId,project.id);
    for(const m of crew) await projects.confirmCollaborator(vaultId,project.id,m.id,m.stellarAddress);
    assert.equal((await projects.listPayoutDrafts(vaultId))[0].canApprove,true);
    await ask("Send 3.5 XLM to "+b+", 4 XLM to "+c+" and 2 XLM to "+a+" for Short Film.");
    const second=(await projects.listPayoutDrafts(vaultId)).find(d=>d.id!==first.id)!;
    assert.equal(second.canApprove,false);
    assert.equal(second.totalXlm,"9.5");
    assert.deepEqual(second.recipients.map(r=>[r.stellarAddress,r.amountXlm,r.verified]),[[b,"3.5",true],[c,"4",false],[a,"2",true]]);
    assert.equal((await projects.listCollaborators(vaultId,project.id)).length,3);
  } finally { await db.close(); }
});

it("uses one explicit recipient per chat without a budget or a made-up exchange rate", async () => {
  const {db,projects,snapshot}=await setup();
  try {
    const vaultId=snapshot.vault.id, threadId=crypto.randomUUID(), now=Date.now();
    const ask=(message:string, id=threadId, nowMs=now)=>handleBobProjectIntent({projects,vaultId,threadId:id,message,nowMs});
    const a=Keypair.random().publicKey(), b=Keypair.random().publicKey();
    assert.match((await ask(a))!.text,/10 minutes/);
    assert.match((await ask("Send 20 XLM",crypto.randomUUID()))!.text,/Paste/);
    assert.match((await ask("Send $10"))!.text,/conversion rate/);
    assert.equal((await projects.listPayoutDrafts(vaultId)).length,0);
    const review=await ask("Send 20 XLM to that wallet there");
    assert.equal(review?.actions[0]?.kind,"review_project_draft");
    const [draft]=await projects.listPayoutDrafts(vaultId);
    assert.equal(draft.projectName,"Direct transfers");
    assert.equal(draft.recipients[0].stellarAddress,a);
    assert.equal(draft.totalXlm,"20");
    assert.equal(draft.spendableXlm,"9,999");
    assert.equal(draft.canApprove,false);
    assert.equal((await projects.listAllocations(vaultId,draft.projectId)).length,0);
    await ask("Send 20 XLM");
    await ask(a); await ask("cancel"); await ask("Send 20 XLM");
    await ask(a); await ask("Send 20 XLM",threadId,now+601000);
    await ask(a); await ask(b.slice(0,-1)+"0"); await ask("Send 20 XLM");
    assert.equal((await projects.listPayoutDrafts(vaultId)).length,1);
    const project=await projects.createProject(vaultId,{name:"Film"});
    await projects.recordAllocation(vaultId,project.id,{kind:"INCOME_ALLOCATION",amountXlm:"100"});
    const next=await ask("send 10 xlm to this address  "+b);
    assert.equal(next?.actions[0]?.kind,"review_project_draft");
    const second=(await projects.listPayoutDrafts(vaultId)).find(d=>d.id!==draft.id)!;
    assert.equal(second.totalXlm,"10");
    assert.equal(second.spendableXlm,"9,899");
    assert.equal(second.recipients[0].stellarAddress,b);
    assert.equal(second.status,"DRAFT");
    const reopened=await ask("Show my draft");
    assert.equal(reopened?.actions[0]?.kind,"review_project_draft");
    assert.deepEqual((await ask("Show my draft",crypto.randomUUID()))?.actions,[]);
    assert.equal((await projects.listPayoutDrafts(vaultId)).length,2);
  } finally {await db.close();}
});

it("accepts a wallet label without dropping extra destinations or weakening validation", async () => {
  const {parseAddressPayments} = await import("./bobStellarRequests.js");
  const address = Keypair.random().publicKey();
  for (const label of ["", "this address  ", "that wallet: ", "the Stellar wallet address:\n"]) {
    assert.deepEqual(parseAddressPayments("Send 15 XLM to " + label + address).payments,
      [{stellarAddress:address,amountXlm:"15"}]);
  }
  for (const invalid of [address.slice(0,-1)+"0", address+" "+address, address+" or "+address, address+" and 2 XLM to "+address]) {
    assert.throws(()=>parseAddressPayments("Send 10 XLM to this address "+invalid));
  }
});

it("blocks a second direct review for an already reserved address and amount", async () => {
  const {db, projects, snapshot} = await setup();
  try {
    const vaultId = snapshot.vault.id;
    const projectId = await projects.directTransferGroup(vaultId);
    const stellarAddress = Keypair.random().publicKey();
    const make = (amountXlm: string) => projects.createAddressDraft(vaultId, projectId, crypto.randomUUID(), [{stellarAddress, amountXlm}]);
    const original = await make("10");
    await projects.confirmCollaborator(vaultId, projectId, original.recipients[0].collaboratorId!, stellarAddress);
    await db.db.prepare("UPDATE payout_drafts SET status = 'APPROVED_FOR_SIGNING' WHERE id = ?").run(original.id);
    const duplicate = await make("10.0");
    assert.equal(duplicate.canApprove, false);
    assert.equal(duplicate.matchingApprovalId, original.id);
    const retry = await handleBobProjectIntent({projects, vaultId, threadId:crypto.randomUUID(),message:"Send 10 XLM to "+stellarAddress});
    assert.match(retry!.text,/original review/);
    assert.equal((await projects.listPayoutDrafts(vaultId)).length,2);
    assert.match(duplicate.approvalBlockedReason ?? "", /identical transfer/);
    await assert.rejects(projects.approvePayoutDraft(vaultId, duplicate.id, duplicate.version), /identical transfer/);
    assert.equal((await make("11")).canApprove, true);
    await projects.cancelPayoutDraft(vaultId, original.id);
    assert.equal((await projects.getPayoutDraft(vaultId, duplicate.id))?.canApprove, true);
  } finally {await db.close();}
});
