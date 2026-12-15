import assert from "node:assert/strict";
import os from "node:os";
import { it } from "node:test";
import { PayFairDatabase } from "../db/database.js";
import { AIAgentProvider } from "../providers/aiAgent.js";
import { SandboxCardIssuerProvider } from "../providers/cardIssuer.js";
import { StellarTestnetProvider } from "../providers/stellar.js";
import { LocalStorageProvider } from "../providers/storage.js";
import { LocalAuthService } from "./authService.js";
import { AutomationService } from "./automationService.js";
import { PayFairService } from "./payfairService.js";
import { WeeklyReportService, type WeeklyReportMailer } from "./weeklyReportService.js";

async function createEnv(initialNowMs = Date.UTC(2026, 11, 1, 9, 0, 0)) {
  let nowMs = initialNowMs;
  const clock = () => nowMs;
  const setClock = (ms: number) => {
    nowMs = ms;
  };
  const db = new PayFairDatabase(":memory:");
  const storage = new LocalStorageProvider(os.tmpdir());
  const service = new PayFairService({
    db,
    cardIssuer: new SandboxCardIssuerProvider(),
    stellar: new StellarTestnetProvider(),
    ai: new AIAgentProvider(),
    storage,
  });
  const auth = new LocalAuthService(db, service);
  const automation = new AutomationService(db, storage, clock);

  const capturedEmails: Array<Parameters<WeeklyReportMailer>[0]> = [];
  let failNextEmails = 0;
  const mailer: WeeklyReportMailer = async (params) => {
    if (failNextEmails > 0) {
      failNextEmails -= 1;
      return { sent: false, provider: "local-outbox", error: "Temporary SMTP 421" };
    }
    capturedEmails.push(params);
    return { sent: true, provider: "local-outbox", id: `cap_${capturedEmails.length}` };
  };

  const weeklyReports = new WeeklyReportService(
    db,
    mailer,
    clock,
    "https://payeven.local",
    "http://localhost:4400",
  );

  const vaultA = await service.createEmptyVault("Ada");
  const vaultB = await service.createEmptyVault("Bola");

  return {
    db,
    storage,
    service,
    auth,
    automation,
    weeklyReports,
    vaultA: vaultA.vault.id,
    vaultB: vaultB.vault.id,
    capturedEmails,
    setClock,
    setFailNextEmails: (n: number) => {
      failNextEmails = n;
    },
    clock,
  };
}

async function enableTurbo(db: PayFairDatabase, vaultId: string) {
  await db.db
    .prepare(
      `UPDATE vaults SET autonomy_mode = 'TURBO', turbo_policy_json = ? WHERE id = ?`,
    )
    .run(
      JSON.stringify({
        maxPerTxNgn: 1_000_000,
        maxMonthlyNgn: 5_000_000,
        allowedTags: ["Bills", "Subscriptions", "Payroll"],
        signerName: "Ada",
        signedAt: new Date().toISOString(),
        agreementHash: "hash",
        stellarTxHash: null,
        killSwitchActive: false,
      }),
      vaultId,
    );
}

it("conserves simulated funds to the exact kobo across allocations, releases, and task deletion", async () => {
  const { service, automation, vaultA } = await createEnv();
  await service.fundMainVault(vaultA, 100_000);

  const snap1 = await service.createTask(vaultA, {
    title: "Spotify Premium",
    tag: "Subscriptions",
    taskType: "RECURRING_BILL",
    schedule: "MONTHLY_1ST",
    recipients: [{ name: "Spotify", identifier: "ada@example.com", amountNgn: 4500.5 }],
  });
  const spotifyId = snap1.tasks[0].id;

  // Persist ₦4,500.50 allocation + ₦20,000 protected reserve.
  const state1 = await automation.persistAllocations(vaultA, {
    reserveNgn: 20_000,
    allocations: [{ taskId: spotifyId, amountNgn: 4500.5 }],
  });
  const afterAlloc = await service.getDashboardSnapshot(vaultA);
  assert.equal(state1.reserveNgn, 20_000);
  assert.equal(state1.allocatedTotalNgn, 4500.5);
  assert.equal(afterAlloc.vault.mainBalanceNgn, 75_499.5);
  assert.equal(
    Math.round((afterAlloc.vault.mainBalanceNgn + state1.reserveNgn + state1.allocatedTotalNgn) * 100),
    10_000_000,
  );

  // Over-allocation beyond total pool must be rejected without mutating balances.
  await assert.rejects(
    () =>
      automation.persistAllocations(vaultA, {
        reserveNgn: 96_000,
        allocations: [{ taskId: spotifyId, amountNgn: 5_000 }],
      }),
    /Insufficient simulated funds/i,
  );

  // Deleting an allocated bill returns its persisted allocation to main balance.
  const afterDelete = await service.deleteTask(vaultA, spotifyId);
  assert.equal(afterDelete.vault.mainBalanceNgn, 80_000);
  assert.equal(afterDelete.autopilot?.allocatedTotalNgn, 0);
  assert.equal(afterDelete.autopilot?.reserveNgn, 20_000);
});

it("honours Ask First, protected reserves, caps, revocation, expiry, and material-edit reapproval", async () => {
  const { db, service, automation, vaultA, clock, setClock } = await createEnv(
    Date.UTC(2026, 11, 1, 10, 0, 0),
  );
  await service.fundMainVault(vaultA, 30_000);

  const snap = await service.createTask(vaultA, {
    title: "Home Wi-Fi",
    tag: "Bills",
    taskType: "RECURRING_BILL",
    schedule: "MONTHLY_1ST",
    recipients: [{ name: "Airtel", identifier: "08024419902", amountNgn: 15_000 }],
  });
  const wifiId = snap.tasks[0].id;

  // Cap below bill amount is rejected.
  await assert.rejects(
    () =>
      automation.authoriseTask(vaultA, wifiId, {
        maxAmountNgn: 10_000,
        expiresAt: new Date(clock() + 30 * 86_400_000).toISOString(),
      }),
    /must cover the bill amount/i,
  );

  // Valid authorisation granted while Ask First is still on.
  await automation.authoriseTask(vaultA, wifiId, {
    maxAmountNgn: 16_000,
    expiresAt: new Date(clock() + 30 * 86_400_000).toISOString(),
  });

  // Under Ask First, due bill is queued as proposal, NOT debited.
  const askFirstRun = await automation.runDueBills(vaultA);
  assert.equal(askFirstRun[0].status, "QUEUED_ASK_FIRST");
  assert.equal((await service.getDashboardSnapshot(vaultA)).vault.mainBalanceNgn, 30_000);

  // Enable Turbo, protect ₦25,000 reserve (leaving only ₦5,000 available < ₦15,000 bill).
  await enableTurbo(db, vaultA);
  await automation.persistAllocations(vaultA, { reserveNgn: 25_000, allocations: [] });
  const reserveBlocked = await automation.runDueBills(vaultA);
  assert.equal(reserveBlocked[0].status, "SKIPPED_INSUFFICIENT_FUNDS");
  assert.equal((await service.getDashboardSnapshot(vaultA)).autopilot?.reserveNgn, 25_000);

  // Material edit (changing recipient identifier) invalidates authorisation.
  await automation.persistAllocations(vaultA, { reserveNgn: 0, allocations: [{ taskId: wifiId, amountNgn: 15_000 }] });
  const editRes = await automation.updateTaskMaterially(vaultA, wifiId, {
    recipients: [{ name: "Airtel", identifier: "08099999999", amountNgn: 15_000 }],
  });
  assert.equal(editRes.reapprovalRequired, true);
  const afterEditRun = await automation.runDueBills(vaultA);
  assert.equal(afterEditRun[0].status, "SKIPPED_NEEDS_REAPPROVAL");

  // Re-approve, then revoke -> must skip.
  await automation.authoriseTask(vaultA, wifiId, {
    maxAmountNgn: 16_000,
    expiresAt: new Date(clock() + 10 * 86_400_000).toISOString(),
  });
  await automation.revokeAuthorisation(vaultA, wifiId, "User revoked");
  const afterRevokeRun = await automation.runDueBills(vaultA);
  assert.equal(afterRevokeRun[0].status, "SKIPPED_NO_AUTH");

  // Re-approve with short expiry, advance clock past expiry -> must skip.
  await automation.authoriseTask(vaultA, wifiId, {
    maxAmountNgn: 16_000,
    expiresAt: new Date(clock() + 1000).toISOString(),
  });
  setClock(clock() + 5000);
  const afterExpiryRun = await automation.runDueBills(vaultA);
  assert.equal(afterExpiryRun[0].status, "SKIPPED_EXPIRED");
});

it("prevents duplicate debits across concurrent runs, retries, and service restarts", async () => {
  const { db, storage, service, automation, vaultA, clock } = await createEnv(
    Date.UTC(2026, 11, 1, 10, 0, 0),
  );
  await service.fundMainVault(vaultA, 50_000);
  await enableTurbo(db, vaultA);

  const snap = await service.createTask(vaultA, {
    title: "Spotify Premium",
    tag: "Subscriptions",
    taskType: "RECURRING_BILL",
    schedule: "MONTHLY_1ST",
    recipients: [{ name: "Spotify", identifier: "ada@example.com", amountNgn: 4500 }],
  });
  const billId = snap.tasks[0].id;
  await automation.persistAllocations(vaultA, {
    reserveNgn: 10_000,
    allocations: [{ taskId: billId, amountNgn: 4500 }],
  });
  await automation.authoriseTask(vaultA, billId, {
    maxAmountNgn: 5000,
    expiresAt: new Date(clock() + 60 * 86_400_000).toISOString(),
  });

  // Fire 3 concurrent runs simultaneously.
  const [r1, r2, r3] = await Promise.all([
    automation.runDueBills(vaultA),
    automation.runDueBills(vaultA),
    automation.runDueBills(vaultA),
  ]);
  const executedCount = [r1[0], r2[0], r3[0]].filter((o) => o.status === "EXECUTED").length;
  assert.equal(executedCount, 1);

  // Simulate process restart with a fresh AutomationService instance.
  const restarted = new AutomationService(db, storage, clock);
  const afterRestart = await restarted.runDueBills(vaultA);
  assert.equal(afterRestart[0].status, "SKIPPED_DUPLICATE");

  // Verify exact balance conservation & single ledger debit + receipt.
  const finalSnap = await service.getDashboardSnapshot(vaultA);
  assert.equal(finalSnap.vault.mainBalanceNgn, 35_500);
  assert.equal(finalSnap.autopilot?.reserveNgn, 10_000);
  assert.equal(finalSnap.autopilot?.allocatedTotalNgn, 0);
  const payouts = finalSnap.transactions.filter((tx) => tx.kind === "TASK_BATCH_PAYOUT");
  assert.equal(payouts.length, 1);
  assert.equal(payouts[0].amountNgn, 4500);
  assert.ok(payouts[0].metadata?.receiptUrl);
});

it("Emergency Mode protects essentials, releases selected allocations, and resumes without catch-up charges", async () => {
  const { db, service, automation, vaultA, clock } = await createEnv(
    Date.UTC(2026, 11, 1, 10, 0, 0),
  );
  await service.fundMainVault(vaultA, 100_000);
  await enableTurbo(db, vaultA);

  await service.createTask(vaultA, {
    title: "Apartment Rent",
    tag: "Bills",
    taskType: "RECURRING_BILL",
    schedule: "MONTHLY_1ST",
    recipients: [{ name: "Landlord", identifier: "0123456789", amountNgn: 50_000 }],
  });
  const snap2 = await service.createTask(vaultA, {
    title: "Spotify Premium",
    tag: "Subscriptions",
    taskType: "RECURRING_BILL",
    schedule: "MONTHLY_1ST",
    recipients: [{ name: "Spotify", identifier: "ada@example.com", amountNgn: 4500 }],
  });
  const rent = snap2.tasks.find((t) => t.title === "Apartment Rent")!;
  const spotify = snap2.tasks.find((t) => t.title === "Spotify Premium")!;

  await automation.persistAllocations(vaultA, {
    reserveNgn: 10_000,
    allocations: [
      { taskId: rent.id, amountNgn: 50_000 },
      { taskId: spotify.id, amountNgn: 4500 },
    ],
  });
  await automation.authoriseTask(vaultA, spotify.id, {
    maxAmountNgn: 5000,
    expiresAt: new Date(clock() + 90 * 86_400_000).toISOString(),
  });

  const preview = await automation.previewEmergencyMode(vaultA);
  assert.equal(preview.protectedBills.length, 1);
  assert.equal(preview.protectedBills[0].title, "Apartment Rent");
  assert.equal(preview.eligibleBills.length, 1);
  assert.equal(preview.eligibleBills[0].title, "Spotify Premium");
  assert.equal(preview.totalReleasableNgn, 4500);
  assert.match(preview.disclaimer, /does not cancel external merchant subscriptions/i);

  // Must require confirmation and protect essential bills.
  await assert.rejects(
    () => automation.pauseEmergencyBills(vaultA, { taskIds: [spotify.id], confirm: false }),
    /confirmation is required/i,
  );
  await assert.rejects(
    () => automation.pauseEmergencyBills(vaultA, { taskIds: [rent.id], confirm: true }),
    /protected essential/i,
  );

  // Pause Spotify -> releases ₦4,500 allocation back to main balance (35,500 -> 40,000).
  const pauseRes = await automation.pauseEmergencyBills(vaultA, {
    taskIds: [spotify.id],
    confirm: true,
  });
  assert.equal(pauseRes.releasedNgn, 4500);
  const pausedSnap = await service.getDashboardSnapshot(vaultA);
  assert.equal(pausedSnap.vault.mainBalanceNgn, 40_000);
  assert.equal(pausedSnap.tasks.find((t) => t.id === spotify.id)?.status, "PAUSED");

  // Resume Spotify in the same cycle -> must NOT fire surprise catch-up charge!
  const resumeRes = await automation.resumeEmergencyBills(vaultA, { taskIds: [spotify.id] });
  assert.equal(resumeRes.nextCycles[spotify.id], "2027-01");
  const runAfterResume = await automation.runDueBills(vaultA);
  const spotifyOutcome = runAfterResume.find((o) => o.taskId === spotify.id);
  assert.equal(spotifyOutcome?.status, "SKIPPED_RESUMED_WAIT");
  assert.equal((await service.getDashboardSnapshot(vaultA)).vault.mainBalanceNgn, 40_000);
});

it("Weekly Bob Report requires verified email, handles timezone, missed runs, retries, deduplication, and unsubscribe", async () => {
  // Monday Dec 14, 2026 06:00 UTC = Monday 07:00 Africa/Lagos (1 hour before Monday 08:00 slot)
  const { db, auth, weeklyReports, capturedEmails, setClock, setFailNextEmails } = await createEnv(
    Date.UTC(2026, 11, 14, 6, 0, 0),
  );
  const session = await auth.signUp({
    name: "Ada Test",
    email: "ada.weekly@example.com",
    password: "Password123!",
  });

  // Unverified user cannot opt in.
  await assert.rejects(
    () =>
      weeklyReports.updateSettings(session.user.vaultId, session.user.id, {
        enabled: true,
        timezone: "Africa/Lagos",
      }),
    /Verify your email/i,
  );

  // Mark email verified and opt in (Monday 08:00 Africa/Lagos).
  await db.db
    .prepare("UPDATE users SET email_verified_at = ? WHERE id = ?")
    .run(new Date().toISOString(), session.user.id);
  await weeklyReports.updateSettings(session.user.vaultId, session.user.id, {
    enabled: true,
    timezone: "Africa/Lagos",
    dayOfWeek: 1,
    hourLocal: 8,
  });

  // Sunday 23:00 Lagos -> not due yet.
  const earlyTick = await weeklyReports.runDueReports();
  assert.equal(earlyTick[0].status, "SKIPPED_NOT_DUE");
  assert.equal(capturedEmails.length, 0);

  // API slept past Monday 08:00 and wakes Wednesday Dec 16, 2026 14:00 UTC (missed run catch-up).
  // Inject 1 temporary failure first to verify retry backoff!
  setClock(Date.UTC(2026, 11, 16, 14, 0, 0));
  setFailNextEmails(1);
  const failTick = await weeklyReports.runDueReports();
  assert.equal(failTick[0].status, "RETRY_PENDING");
  assert.equal(capturedEmails.length, 0);

  // 2 minutes later -> still within 5m retry backoff.
  setClock(Date.UTC(2026, 11, 16, 14, 2, 0));
  const backoffTick = await weeklyReports.runDueReports();
  assert.equal(backoffTick[0].status, "SKIPPED_BACKOFF");

  // 6 minutes later -> retry succeeds!
  setClock(Date.UTC(2026, 11, 16, 14, 6, 0));
  const sentTick = await weeklyReports.runDueReports();
  assert.equal(sentTick[0].status, "SENT");
  assert.equal(capturedEmails.length, 1);
  assert.match(capturedEmails[0].reportUrl, /\/dashboard\?tab=yield&weeklyReport=2026-W51$/);
  assert.match(capturedEmails[0].unsubscribeUrl, /\/api\/weekly-report\/unsubscribe\?token=/);

  // Re-running in the same week -> zero duplicates.
  const dupTick = await weeklyReports.runDueReports();
  assert.equal(dupTick[0].status, "SKIPPED_ALREADY_SENT");
  assert.equal(capturedEmails.length, 1);

  // One-click unsubscribe token turns off weekly reports.
  const token = new URL(capturedEmails[0].unsubscribeUrl).searchParams.get("token")!;
  assert.equal(await weeklyReports.unsubscribeByToken(token), true);

  // Next week Monday -> 0 emails sent because user unsubscribed.
  setClock(Date.UTC(2026, 11, 21, 9, 0, 0));
  const afterUnsub = await weeklyReports.runDueReports();
  assert.equal(afterUnsub.length, 0);
  assert.equal(capturedEmails.length, 1);
});

it("enforces strict account isolation across vaults", async () => {
  const { service, automation, vaultA, vaultB, clock } = await createEnv();
  await service.fundMainVault(vaultA, 50_000);
  await service.fundMainVault(vaultB, 50_000);

  const snapA = await service.createTask(vaultA, {
    title: "Spotify A",
    tag: "Subscriptions",
    taskType: "RECURRING_BILL",
    schedule: "MONTHLY_1ST",
    recipients: [{ name: "Spotify", identifier: "a@example.com", amountNgn: 4500 }],
  });
  const taskA = snapA.tasks[0].id;

  // Vault B cannot allocate, authorise, or pause Vault A's task.
  await assert.rejects(() =>
    automation.persistAllocations(vaultB, { allocations: [{ taskId: taskA, amountNgn: 4500 }] }),
  );
  await assert.rejects(() =>
    automation.authoriseTask(vaultB, taskA, {
      maxAmountNgn: 5000,
      expiresAt: new Date(clock() + 30 * 86_400_000).toISOString(),
    }),
  );
  await assert.rejects(() =>
    automation.pauseEmergencyBills(vaultB, { taskIds: [taskA], confirm: true }),
  );
});

it("enforces Turbo monthly cap and allowed categories across competing due bills", async () => {
  const { db, service, automation, vaultA, clock } = await createEnv(
    Date.UTC(2026, 11, 1, 10, 0, 0),
  );
  await service.fundMainVault(vaultA, 50_000);
  await db.db
    .prepare("UPDATE vaults SET autonomy_mode = 'TURBO', turbo_policy_json = ? WHERE id = ?")
    .run(
      JSON.stringify({
        maxPerTxNgn: 10_000,
        maxMonthlyNgn: 7_000,
        allowedTags: ["Subscriptions"],
        signerName: "Ada",
        signedAt: new Date().toISOString(),
        agreementHash: "hash",
        stellarTxHash: null,
        killSwitchActive: false,
      }),
      vaultA,
    );

  const s1 = await service.createTask(vaultA, {
    title: "Spotify One",
    tag: "Subscriptions",
    taskType: "RECURRING_BILL",
    schedule: "MONTHLY_1ST",
    recipients: [{ name: "Spotify", identifier: "a@example.com", amountNgn: 4500 }],
  });
  const s2 = await service.createTask(vaultA, {
    title: "Spotify Two",
    tag: "Subscriptions",
    taskType: "RECURRING_BILL",
    schedule: "MONTHLY_1ST",
    recipients: [{ name: "Spotify", identifier: "b@example.com", amountNgn: 4500 }],
  });
  const s3 = await service.createTask(vaultA, {
    title: "Disallowed Tag Bill",
    tag: "Bills",
    taskType: "RECURRING_BILL",
    schedule: "MONTHLY_1ST",
    recipients: [{ name: "Other", identifier: "c@example.com", amountNgn: 1000 }],
  });

  for (const t of s3.tasks) {
    await automation.authoriseTask(vaultA, t.id, {
      maxAmountNgn: 5000,
      expiresAt: new Date(clock() + 30 * 86_400_000).toISOString(),
    });
  }

  const outcomes = await automation.runDueBills(vaultA);
  const executed = outcomes.filter((o) => o.status === "EXECUTED");
  const queued = outcomes.filter((o) => o.status === "QUEUED_ASK_FIRST");
  assert.equal(executed.length, 1);
  assert.equal(queued.length, 2);
  assert.equal((await service.getDashboardSnapshot(vaultA)).vault.mainBalanceNgn, 45_500);
});

it("uses a bill's persisted allocation first when approving an Ask First proposal on a ₦0 available wallet", async () => {
  const { service, automation, vaultA, clock } = await createEnv(
    Date.UTC(2026, 11, 1, 10, 0, 0),
  );
  await service.fundMainVault(vaultA, 4500);
  const snap = await service.createTask(vaultA, {
    title: "Spotify Allocated",
    tag: "Subscriptions",
    taskType: "RECURRING_BILL",
    schedule: "MONTHLY_1ST",
    recipients: [{ name: "Spotify", identifier: "ada@example.com", amountNgn: 4500 }],
  });
  const taskId = snap.tasks[0].id;

  // Allocate 100% of funds to the bill, leaving ₦0 in mainBalanceNgn.
  await automation.persistAllocations(vaultA, {
    reserveNgn: 0,
    allocations: [{ taskId, amountNgn: 4500 }],
  });
  assert.equal((await service.getDashboardSnapshot(vaultA)).vault.mainBalanceNgn, 0);

  await automation.authoriseTask(vaultA, taskId, {
    maxAmountNgn: 4500,
    expiresAt: new Date(clock() + 30 * 86_400_000).toISOString(),
  });

  // Ask First queues a proposal.
  const run = await automation.runDueBills(vaultA);
  assert.equal(run[0].status, "QUEUED_ASK_FIRST");

  const withProposal = await service.getDashboardSnapshot(vaultA);
  const proposal = withProposal.proposals.find((p) => p.taskId === taskId && p.status === "PENDING_APPROVAL");
  assert.ok(proposal);

  // Approving the proposal succeeds by debiting the persisted allocation first.
  const afterApprove = await service.approveProposal(vaultA, proposal.id);
  assert.equal(afterApprove.vault.mainBalanceNgn, 0);
  assert.equal(afterApprove.autopilot?.allocatedTotalNgn, 0);
  assert.equal(afterApprove.transactions.filter((tx) => tx.kind === "TASK_BATCH_PAYOUT").length, 1);
});
