import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import express from "express";
import { once } from "node:events";
import { createPayFairRouter } from "../routes/payfairRoutes.js";
import { MAX_SUB_CARDS } from "@payfair/shared";
import { PayFairDatabase } from "../db/database.js";
import { AIAgentProvider } from "../providers/aiAgent.js";
import { SandboxCardIssuerProvider } from "../providers/cardIssuer.js";
import {
  StellarTestnetProvider,
  type ProvisionedStellarVault,
  type StellarSettlementResult,
} from "../providers/stellar.js";
import { LocalStorageProvider } from "../providers/storage.js";
import { hashSessionToken, LocalAuthService } from "./authService.js";
import { AuthEmailCodes } from "./authEmailCodes.js";
import { buildBobReply, buildBobReplyAsync } from "./bobChat.js";
import { bobWalletReply, readWalletApproval } from "./bobWallet.js";
import { lookupCoinGeckoToken } from "./coingeckoService.js";
import { PayFairService } from "./payfairService.js";

class MockStellarProvider extends StellarTestnetProvider {
  public override async fundWithFriendbot(): Promise<boolean> {
    return true;
  }

  public override async getTestnetXlmBalance(): Promise<string | null> {
    return null;
  }

  public override async provisionDemoVault(): Promise<ProvisionedStellarVault> {
    return {
      mainPublicKey: "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
      mainSecretKey: "SAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAB2",
      yieldPublicKey: "GBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBX7A",
      yieldSecretKey: "SBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB2A",
      fundedOnTestnet: true,
    };
  }

  public override async submitYieldSweep(): Promise<StellarSettlementResult> {
    return {
      settledOnChain: true,
      txHash: "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2",
      explorerUrl:
        "https://stellar.expert/explorer/testnet/tx/a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2",
      note: "Mock settled yield sweep",
    };
  }

  public override async submitAtomicBatchPayout(): Promise<StellarSettlementResult> {
    return {
      settledOnChain: true,
      txHash: "f1e2d3c4b5a6f1e2d3c4b5a6f1e2d3c4b5a6f1e2d3c4b5a6f1e2d3c4b5a6f1e2",
      explorerUrl:
        "https://stellar.expert/explorer/testnet/tx/f1e2d3c4b5a6f1e2d3c4b5a6f1e2d3c4b5a6f1e2d3c4b5a6f1e2d3c4b5a6f1e2",
      note: "Mock settled atomic batch",
    };
  }

  public override async anchorTurboAgreement(): Promise<{
    agreementHash: string;
    settlement: StellarSettlementResult;
  }> {
    return {
      agreementHash: "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
      settlement: {
        settledOnChain: true,
        txHash: "1111222233334444555566667777888899990000aaaabbbbccccddddeeeeffff",
        explorerUrl:
          "https://stellar.expert/explorer/testnet/tx/1111222233334444555566667777888899990000aaaabbbbccccddddeeeeffff",
        note: "Mock turbo agreement anchored",
      },
    };
  }

  public override async anchorKillSwitchRevocation(): Promise<StellarSettlementResult> {
    return {
      settledOnChain: true,
      txHash: "eeeeffff0000111122223333444455556666777788889999aaaabbbbccccdddd",
      explorerUrl:
        "https://stellar.expert/explorer/testnet/tx/eeeeffff0000111122223333444455556666777788889999aaaabbbbccccdddd",
      note: "Mock kill switch anchored",
    };
  }
}

function createTestService() {
  const db = new PayFairDatabase(":memory:");
  return new PayFairService({
    db,
    cardIssuer: new SandboxCardIssuerProvider(),
    stellar: new MockStellarProvider(),
    ai: new AIAgentProvider(),
    storage: new LocalStorageProvider(path.join(os.tmpdir(), "payfair-test-receipts")),
  });
}

describe("PayFairService core treasury engine", () => {
  it("recognizes conversational buy requests, market research, and conflicting trade verbs", async (t) => {
    t.mock.method(globalThis, "fetch", async () =>
      Response.json({ bitcoin: { usd: 47000, usd_24h_change: -4.25 } }));
    for (const message of ["I want to buy BTC", "I would like to buy some Bitcoin", "Can I buy some Bitcoin?",
      "Bitcoin is the coin I'd like to buy today"]) {
      const result = await bobWalletReply("demo", message);
      assert.match(result?.text ?? "", /buy Bitcoin/i);
      assert.equal(result?.actions[0]?.kind, "buy_coin");
    }
    const research = await bobWalletReply("demo", "Is it a good time to buy Bitcoin?");
    assert.match(research?.text ?? "", /down 4.25%/);
    assert.deepEqual(research?.actions, []);
    const ambiguous = await bobWalletReply("demo", "I might buy or sell Bitcoin");
    assert.match(ambiguous?.text ?? "", /buy Bitcoin, sell it/);
    assert.deepEqual(ambiguous?.actions, []);
    const decline = await bobWalletReply("demo", "I don't want to buy Bitcoin");
    assert.match(decline?.text ?? "", /leave Bitcoin alone/);
    assert.deepEqual(decline?.actions, []);
  });

  it("fetches CoinGecko market data and requires a vault-bound approval for a wallet debit", async (t) => {
    t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.includes("frankfurter.dev")) return Response.json({base:"USD",quote:"NGN",rate:1550,date:new Date().toISOString().slice(0,10)});
      if (url.includes("/simple/price?ids=bitcoin")) {
        return Response.json({ bitcoin: { usd: 47000 } });
      }
      if (url.includes("/coins/base/contract/")) {
        return Response.json({ id: "usd-coin", name: "USD Coin", symbol: "usdc", market_data: { current_price: { usd: 1 } } });
      }
      return new Response(null, { status: 404 });
    });
    assert.equal((await lookupCoinGeckoToken("BTC")).priceUsd, 47000);
    const wallet = "0x" + "a".repeat(40);
    const other = "0x" + "b".repeat(40);
    const lookup = await bobWalletReply("alice", "Base " + wallet);
    const buy = lookup?.actions[0];
    assert.equal(buy?.kind, "buy_coin");
    if (buy?.kind !== "buy_coin") assert.fail("Expected a purchase button");
    const purchase = (await bobWalletReply("alice", "10", buy.token))?.actions[0];
    assert.equal(purchase?.kind, "review_wallet");
    if (purchase?.kind !== "review_wallet") assert.fail("Expected a review card");
    assert.equal(purchase.draft.kind, "buy");
    assert.equal(purchase.amountNgn, 15500);
    assert.equal(readWalletApproval("bob", purchase.token), null);
    assert.equal(readWalletApproval("alice", purchase.token.replace(/^./, "X")), null);

    const service = createTestService();
    const start = await service.createEmptyVault("Demo");
    const snapshot = await service.fundMainVault(start.vault.id, 50000);
    const ask = "Send $10 each on Base to " + wallet + " " + other;
    const action = (await bobWalletReply(start.vault.id, ask))?.actions[0];
    if (action?.kind !== "review_wallet") assert.fail("Expected a batch review");
    const approval = readWalletApproval(start.vault.id, action.token);
    assert.ok(approval);
    assert.equal((await service.getDashboardSnapshot(start.vault.id)).vault.mainBalanceNgn, snapshot.vault.mainBalanceNgn);
    assert.equal(await service.recordBobWalletSimulation(start.vault.id, approval.id, action.draft, action.amountNgn), true);
    assert.equal(await service.recordBobWalletSimulation(start.vault.id, approval.id, action.draft, action.amountNgn), true);
    assert.equal(await service.recordBobWalletSimulation(start.vault.id, "different-id", action.draft, action.amountNgn), false);
    const updated = await service.getDashboardSnapshot(start.vault.id);
    assert.equal(updated.vault.mainBalanceNgn, snapshot.vault.mainBalanceNgn - 31000);
    assert.equal(updated.transactions.filter(row => row.kind === "BOB_WALLET_SIMULATION").length, 1);
  });

  it("replays simulated holdings, spends crypto once, and isolates chat history", async t => {
    t.mock.method(globalThis, "fetch", async (url:string) => url.includes("frankfurter.dev") ? Response.json({base:"USD",quote:"NGN",rate:1550,date:new Date().toISOString().slice(0,10)}) : Response.json({
      bitcoin: { usd: 47000 }, tether: { usd: 1 }, "usd-coin": { usd: 1 }, solana: { usd: 50 }
    }));
    const service = createTestService();
    const id = (await service.createEmptyVault("Test")).vault.id;
    await service.fundMainVault(id, 50000);
    const select = (await bobWalletReply(id, "Please buy BTC"))?.actions[0];
    if (select?.kind !== "buy_coin") assert.fail();
    for (const raw of ["10", "10 USD", "10 USDT", "10 USDC", "₦15,500", "0.2 SOL"]) {
      const action = (await bobWalletReply(id, raw, select.token))?.actions[0];
      if (action?.kind !== "review_wallet" || action.draft.kind !== "buy") assert.fail(raw);
      assert.equal(action.draft.amountUsd, 10);
      assert.equal(action.draft.symbol, "BTC");
    }
    const stable = (await bobWalletReply(id, "Buy 10 USDT"))?.actions[0];
    if (stable?.kind !== "review_wallet" || stable.draft.kind !== "buy") assert.fail();
    assert.equal(stable.draft.units,10);
    assert.equal(stable.draft.symbol,"USDT");
    const cash = (await bobWalletReply(id, "Buy $10 worth of USDC"))?.actions[0];
    const swap = (await bobWalletReply(id, "Buy BTC with 10 USDC"))?.actions[0];
    if (cash?.kind !== "review_wallet" || swap?.kind !== "review_wallet") assert.fail();
    const spend = (key:string) => service.recordBobWalletSimulation(id,key,swap.draft,swap.amountNgn);
    assert.equal(await spend("early"),false);
    await service.recordBobWalletSimulation(id,"cash",cash.draft,cash.amountNgn);
    assert.equal((await service.getDashboardSnapshot(id)).simulatedAssets?.[0].units,10);
    assert.deepEqual(await Promise.all([spend("swap"),spend("swap")]), [true,true]);
    assert.equal(await spend("again"),false);
    const snapshot = await service.getDashboardSnapshot(id);
    assert.equal(snapshot.vault.mainBalanceNgn,34500);
    assert.equal(snapshot.simulatedAssets?.length,1);
    assert.equal(snapshot.simulatedAssets?.[0].symbol,"BTC");
    assert.equal(snapshot.simulatedHistory?.length,2);
    await service.saveThread(id,"one",["Hi","Hello"]);
    await service.saveThread(id,"one",["Hi"]);
    assert.deepEqual((await service.chatHistory(id))[0].messages,["Hi","Hello"]);
    assert.deepEqual(await service.chatHistory("another"),[]);
    await service.clearChatHistory(id);
    assert.deepEqual(await service.chatHistory(id),[]);
  });

  it("requires a valid signup code and revokes old sessions after a single-use password reset", async () => {
    const db = new PayFairDatabase(":memory:");
    const service = new PayFairService({
      db,
      cardIssuer: new SandboxCardIssuerProvider(),
      stellar: new MockStellarProvider(),
      ai: new AIAgentProvider(),
      storage: new LocalStorageProvider(path.join(os.tmpdir(), "payfair-test-email")),
    });
    const secret = "synthetic-test-email-code-secret-32";
    const auth = new LocalAuthService(db, service, secret);
    const codes = new AuthEmailCodes(db, secret);
    const email = "verified@example.test";
    const input = { name: "Email Test", email, password: "example-password-old" };
    await assert.rejects(auth.signUp(input), /verification code/);
    const signup = await codes.issue(email, "signup");
    assert.ok(signup);
    assert.equal(await codes.issue(email, "signup"), null);
    assert.equal(await codes.consume(email, "reset", signup), false);
    const session = await auth.signUp({ ...input, code: signup });
    assert.equal(await auth.emailVerified(session.user.id), true);
    assert.equal(await codes.consume(email, "signup", signup), false);

    const reset = await codes.issue(email, "reset");
    assert.ok(reset);
    await auth.resetPassword(email, reset, "example-password-new");
    assert.equal(await auth.getSessionUser(session.token), null);
    await assert.rejects(auth.resetPassword(email, reset, "another-test-password"), /Invalid or expired/);
    await assert.rejects(auth.login(input), /incorrect password/i);
    assert.equal((await auth.login({ email, password: "example-password-new" })).user.id, session.user.id);

    const current=await auth.login({email,password:"example-password-new"});
    await auth.setupPin(current.user.id,"4179");
    const recovery=await codes.issue(email,"pin");
    assert.ok(recovery);
    assert.equal(await auth.resetPin(current.user,recovery==="123456"?"654321":"123456","9518"),false);
    assert.equal(await auth.verifyPin(current.user.id,"4179"),true);
    assert.equal(await auth.resetPin(current.user,recovery,"9518"),true);
    assert.equal(await auth.getSessionUser(current.token),null);
    assert.equal(await auth.resetPin(current.user,recovery,"3145"),false);
    assert.equal(await auth.verifyPin(current.user.id,"4179"),false);
    assert.equal(await auth.verifyPin(current.user.id,"9518"),true);

    const throttled = await codes.issue("ratelimit@example.test", "signup");
    assert.ok(throttled);
    const wrong = throttled === "000000" ? "111111" : "000000";
    for (let attempt = 0; attempt < 5; attempt++) assert.equal(await codes.consume("ratelimit@example.test", "signup", wrong), false);
    assert.equal(await codes.consume("ratelimit@example.test", "signup", throttled), false);
    const expired = await codes.issue("expired@example.test", "reset");
    assert.ok(expired);
    await db.db.prepare("UPDATE auth_email_codes SET expires_at = 1 WHERE email = ?").run("expired@example.test");
    assert.equal(await codes.consume("expired@example.test", "reset", expired), false);
  });
  it("links verified Google sign-in to the same password account and retains its PIN and recovery", async (t) => {
    const db = new PayFairDatabase(":memory:");
    const service = new PayFairService({
      db,
      cardIssuer: new SandboxCardIssuerProvider(),
      stellar: new MockStellarProvider(),
      ai: new AIAgentProvider(),
      storage: new LocalStorageProvider(path.join(os.tmpdir(), "payfair-test-google")),
    });
    const secret = "synthetic-test-google-code-secret-32";
    const auth = new LocalAuthService(db, service, secret);
    const codes = new AuthEmailCodes(db, secret);
    for (const [name, value] of Object.entries({ SUPABASE_URL: "https://example.test", SUPABASE_ANON_KEY: "synthetic-key" })) {
      const old = process.env[name];
      process.env[name] = value;
      t.after(() => {
        if (old === undefined) delete process.env[name];
        else process.env[name] = old;
      });
    }
    const email = "link-test@gmail.com";
    const password = "synthetic-verified-password";
    const code = await codes.issue(email, "signup");
    assert.ok(code);
    const session = await auth.signUp({ name: "Google Test", email, password, code });
    const user = await auth.setupPin(session.user.id, "2468");
    let googleEmail = "different@example.test";
    let supabaseId = "synthetic-google-id";
    const profile = { sub: "other", email, email_verified: true };
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
      if (url === "https://openidconnect.googleapis.com/v1/userinfo") {
        assert.equal(new Headers(init.headers).get("Authorization"), "Bearer synthetic-provider-token");
        return Response.json(profile);
      }
      return Response.json({
        provider_token: "synthetic-provider-token",
        user: { id: supabaseId, email: googleEmail, email_confirmed_at: "2026-01-01", identities: [{ provider: "google", id: "verified-sub" }] },
      });
    });
    await assert.rejects(auth.linkSupabaseGoogleCode(user, "code", "verifier", password), /matches your PayEven email/);
    googleEmail = email;
    await assert.rejects(auth.exchangeSupabaseGoogleCode("code", "verifier"), /Connect Google in Settings/);
    profile.sub = "verified-sub";
    profile.email_verified = false;
    await assert.rejects(auth.exchangeSupabaseGoogleCode("code", "verifier"), /Connect Google in Settings/);
    profile.email_verified = true;
    profile.email = "different@gmail.com";
    await assert.rejects(auth.exchangeSupabaseGoogleCode("code", "verifier"), /Connect Google in Settings/);
    profile.email = email;
    const returning = await auth.exchangeSupabaseGoogleCode("code", "verifier");
    assert.equal(returning.user.id, user.id);
    assert.equal(returning.user.vaultId, user.vaultId);
    assert.equal(await auth.pinAccess(returning.token, returning.user), "unlock");
    assert.equal((await auth.login({ email, password })).user.id, user.id);
    await db.db.prepare("UPDATE users SET email_verified_at = NULL WHERE id = ?").run(user.id);
    const legacy = await auth.exchangeSupabaseGoogleCode("code", "verifier");
    assert.equal(legacy.user.id, user.id);
    assert.equal(legacy.user.vaultId, user.vaultId);
    assert.equal(await auth.pinAccess(legacy.token, legacy.user), "unlock");
    assert.equal(await auth.emailVerified(user.id), false);
    await assert.rejects(auth.linkSupabaseGoogleCode(user, "code", "verifier", "wrong-password"), /Incorrect PayEven password/);
    await auth.linkSupabaseGoogleCode(user, "code", "verifier", password);
    const googleSession = await auth.exchangeSupabaseGoogleCode("code", "verifier");
    assert.equal(googleSession.user.id, user.id);
    assert.equal(googleSession.user.vaultId, user.vaultId);
    assert.equal(await auth.pinAccess(googleSession.token, googleSession.user), "unlock");
    assert.equal((await auth.login({ email, password })).user.id, user.id);
    const reset = await codes.issue(email, "reset");
    assert.ok(reset);
    const newPassword = "synthetic-replacement-password";
    await auth.resetPassword(email, reset, newPassword);
    assert.equal((await auth.login({ email, password: newPassword })).user.id, user.id);
    assert.equal((await auth.exchangeSupabaseGoogleCode("code", "verifier")).user.id, user.id);
    supabaseId = "another-google-id";
    await assert.rejects(auth.exchangeSupabaseGoogleCode("code", "verifier"), /Connect Google in Settings/);
    googleEmail = "another-account@example.test";
    const first = await auth.exchangeSupabaseGoogleCode("code", "verifier");
    assert.notEqual(first.user.vaultId, user.vaultId);
    assert.equal(await auth.pinAccess(first.token, first.user), "setup");
    assert.equal((await auth.exchangeSupabaseGoogleCode("code", "verifier")).user.id, first.user.id);
    await db.close();
  });

  it("requires PIN enrolment, relocks idle and fresh sessions, and creates a wallet on the same vault", async () => {
    const db = new PayFairDatabase(":memory:");
    const receiptsDir = path.join(os.tmpdir(), "payfair-test-pin-wallet");
    const service = new PayFairService({
      db,
      cardIssuer: new SandboxCardIssuerProvider(),
      stellar: new MockStellarProvider(),
      ai: new AIAgentProvider(),
      storage: new LocalStorageProvider(receiptsDir),
    });
    const auth = new LocalAuthService(db, service);
    const account = { name: "PIN Check", email: "pin@test.invalid", password: "test-password-987" };
    const user = await auth.signUp(account);
    const app = express().use(express.json()).use("/api", createPayFairRouter(service, receiptsDir, auth));
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const base = `http://127.0.0.1:${address.port}/api`;
    const request = (route: string, payload?: object, token = user.token) => fetch(base + route, {
      method: payload ? "POST" : "GET",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: payload ? JSON.stringify(payload) : undefined,
    });
    const vault = `/vault/${user.user.vaultId}`;
    try {
      const dashboard = "/auth/me?dashboard=1";
      const beforeSetup = await (await request(dashboard)).json();
      assert.equal(beforeSetup.pinAccess, "setup");
      assert.equal(beforeSetup.snapshot, undefined);
      assert.equal((await request(dashboard, undefined, "invalid")).status, 401);
      assert.equal((await request("/vault")).status, 423);
      assert.equal((await request(`${vault}/wallet`, {})).status, 423);
      const setup = await request("/auth/pin/setup?dashboard=1", { pin: "5829" });
      assert.equal(setup.status, 200);
      assert.equal(setup.headers.get("cache-control"), "private, no-store");
      assert.equal((await setup.json()).snapshot.vault.id, user.user.vaultId);
      assert.equal((await request("/auth/pin/setup", { pin: "9204" })).status, 409);

      const unlocked = await request(dashboard);
      assert.equal(unlocked.headers.get("cache-control"), "private, no-store");
      const combined = await unlocked.json();
      assert.equal(combined.pinAccess, "ready");
      assert.equal(combined.snapshot.vault.id, user.user.vaultId);
      assert.equal((await (await request("/auth/me")).json()).snapshot, undefined);
      const walletResponse = await request(`${vault}/wallet`, {});
      assert.equal(walletResponse.status, 200);
      const created = (await walletResponse.json()).vault;
      assert.equal(created.id, user.user.vaultId);
      assert.match(created.stellarPublicKey, /^G[A-Z2-7]{55}$/);
      assert.equal(created.mainBalanceNgn, 0);
      assert.equal(created.stellarSecretKey, undefined);
      const repeated = await request(`${vault}/wallet`, {}).then((r) => r.json());
      assert.equal(repeated.vault.stellarPublicKey, created.stellarPublicKey);
      assert.equal((await request(`${vault}/wallet/faucet`, {})).status, 200);
      assert.equal((await request(`${vault}/wallet/faucet`, {})).status, 429);
      assert.equal((await request("/vault/another-vault/wallet", {})).status, 403);
      assert.equal((await request(`${vault}/wallet/recovery`, { pin: "9204" })).status, 403);
      const recovery = await request(`${vault}/wallet/recovery`, { pin: "5829" });
      assert.equal(recovery.headers.get("cache-control"), "no-store");
      const recoveryKey = await recovery.json();
      assert.equal(recoveryKey.publicKey, created.stellarPublicKey);
      assert.match(recoveryKey.secretKey, /^S[A-Z2-7]{55}$/);

      await db.db.prepare("UPDATE sessions SET pin_active_at = 1 WHERE token = ?").run(hashSessionToken(user.token));
      assert.equal((await request("/vault")).status, 423);
      const expired = await (await request(dashboard)).json();
      assert.equal(expired.pinAccess, "unlock");
      assert.equal(expired.snapshot, undefined);
      assert.equal((await request("/auth/pin/unlock", { pin: "9204" })).status, 403);
      assert.equal((await request("/auth/pin/unlock", { pin: "5829" })).status, 200);
      assert.equal((await request("/auth/pin/settings", { timeoutMinutes: 0 })).status, 200);
      await db.db.prepare("UPDATE sessions SET pin_active_at = 1 WHERE token = ?").run(hashSessionToken(user.token));
      assert.equal((await request("/vault")).status, 200);
      const fresh = await auth.login(account);
      assert.equal((await request("/vault", undefined, fresh.token)).status, 423);
      const pinRoute = "/auth/pin/unlock?dashboard=1";
      const failed = await request(pinRoute, { pin: "9204" }, fresh.token);
      assert.equal(failed.status, 403);
      assert.equal((await failed.json()).snapshot, undefined);
      assert.equal((await request("/vault", undefined, fresh.token)).status, 423);
      const success = await request(pinRoute, { pin: "5829" }, fresh.token);
      assert.equal(success.headers.get("cache-control"), "private, no-store");
      assert.equal((await success.json()).snapshot.vault.id, user.user.vaultId);
      await auth.logout(fresh.token);
      assert.equal((await request(pinRoute, { pin: "5829" }, fresh.token)).status, 401);
    } finally {
      server.close();
    }
  });
  it("enforces the 10 virtual sub-card cap per account", async () => {
    const service = createTestService();
    const initial = await service.createDemoVault("Test Builder");
    assert.equal(initial.cards.length, 5);

    for (let i = 6; i <= MAX_SUB_CARDS; i++) {
      await service.createSubCard(initial.vault.id, {
        label: `Card ${i}`,
        category: "SUBSCRIPTION",
        linkedService: `Service ${i}`,
        tag: "Subscriptions",
        monthlyBudgetNgn: 5000,
        initialAllocationNgn: 5000,
        inactivityThresholdDays: 14,
        autoSweepEnabled: true,
      });
    }

    const atCap = await service.getDashboardSnapshot(initial.vault.id);
    assert.equal(atCap.cards.length, MAX_SUB_CARDS);

    await assert.rejects(async () => {
      await service.createSubCard(initial.vault.id, {
        label: "Card 11",
        category: "SUBSCRIPTION",
        linkedService: "Overflow",
        tag: "Subscriptions",
        monthlyBudgetNgn: 5000,
        initialAllocationNgn: 1000,
        inactivityThresholdDays: 14,
        autoSweepEnabled: true,
      });
    }, /maximum 10 virtual sub-cards/i);
  });

  it("detects inactive subscriptions, freezes card, blocks renewal, and sweeps idle balance to yield", async () => {
    const service = createTestService();
    const initial = await service.createDemoVault("Test Builder");
    const spotifyCard = initial.cards.find((c) => c.linkedService === "Spotify");
    assert.ok(spotifyCard);

    const pendingSpotifyProposal = initial.proposals.find(
      (p) => p.cardId === spotifyCard.id && p.status === "PENDING_APPROVAL"
    );
    assert.ok(pendingSpotifyProposal, "Spotify inactivity should create pending proposal");

    const beforeYield = initial.vault.yieldBalanceNgn;
    const afterApprove = await service.approveProposal(
      initial.vault.id,
      pendingSpotifyProposal.id
    );

    const updatedSpotify = afterApprove.cards.find((c) => c.id === spotifyCard.id);
    assert.equal(updatedSpotify?.status, "FROZEN");
    assert.equal(updatedSpotify?.allocatedBalanceNgn, 0);
    assert.equal(
      afterApprove.vault.yieldBalanceNgn,
      beforeYield + spotifyCard.allocatedBalanceNgn
    );

    const blockedCharge = await service.simulateCardCharge(
      initial.vault.id,
      spotifyCard.id,
      "Spotify Recurring",
      2500
    );
    assert.equal(blockedCharge.approved, false);
  });

  it("queues tagged tasks in Ask-First Mode and auto-executes in Signed Turbo Mode until Kill Switch", async () => {
    const service = createTestService();
    const initial = await service.createDemoVault("Test Builder");
    const jambTask = initial.tasks.find((t) => t.tag === "JAMB Batch");
    assert.ok(jambTask);

    // Ask-First Mode queues for approval
    const askFirstRun = await service.triggerTask(initial.vault.id, jambTask.id);
    assert.equal(askFirstRun.mode, "QUEUED_FOR_APPROVAL");

    // Sign Turbo Autonomy Agreement
    const turboSnap = await service.signTurboAgreement(initial.vault.id, {
      signerName: "Test Builder",
      maxPerTxNgn: 100_000,
      maxMonthlyNgn: 500_000,
      allowedTags: ["JAMB Batch", "Bills"],
    });
    assert.equal(turboSnap.vault.autonomyMode, "TURBO");
    assert.ok(turboSnap.vault.turboPolicy?.agreementHash);

    // Now JAMB Batch executes immediately in Turbo Mode
    const turboRun = await service.triggerTask(initial.vault.id, jambTask.id);
    assert.equal(turboRun.mode, "EXECUTED");
    assert.ok(turboRun.stellarTxHash);

    // Kill Switch immediately revokes Turbo Mode
    const revoked = await service.triggerKillSwitch(initial.vault.id);
    assert.equal(revoked.vault.autonomyMode, "ASK_FIRST");
    assert.equal(revoked.vault.turboPolicy?.killSwitchActive, true);
  });

  it("parses raw JAMB candidate lists and strips duplicates", async () => {
    const service = createTestService();
    const parsed = await service.parseRawBatchList(
      `1. Chidi Okeke, 08031112233, 7700
       2. Bola Adewale, 08094445566, 7700
       3. Chidi Duplicate, 08031112233, 7700`,
      "BATCH_REGISTRATION",
      7700
    );
    assert.equal(parsed.recipients.length, 2);
    assert.equal(parsed.warnings.length, 1);
  });

  it("flags expiring free trials with cheaper alternatives and persists cancellation memo on receipt", async () => {
    const service = createTestService();
    const initial = await service.createDemoVault("Test Builder");

    const adobeCard = initial.cards.find(
      (c) => c.linkedService === "Adobe CC"
    );
    assert.ok(adobeCard, "Starter vault should seed a 7-day free trial card");
    assert.equal(adobeCard.isFreeTrial, true);
    assert.equal(adobeCard.trialDaysTotal, 7);
    assert.equal(adobeCard.trialDaysRemaining, 1);
    assert.ok(
      adobeCard.cheaperAlternative &&
        adobeCard.cheaperAlternative.annualSavingsNgn > 0,
      "Card should carry a cheaper alternative suggestion"
    );

    const trialProposal = initial.proposals.find(
      (p) => p.cardId === adobeCard.id && p.status === "PENDING_APPROVAL"
    );
    assert.ok(trialProposal, "Expiring free trial should generate a pending alert");
    assert.equal(trialProposal.isFreeTrialAlert, true);

    const memo = "Canceling 7-day Adobe trial before 28,500 NGN debits";
    const afterCancel = await service.approveProposal(
      initial.vault.id,
      trialProposal.id,
      memo
    );

    const frozenAdobe = afterCancel.cards.find((c) => c.id === adobeCard.id);
    assert.equal(frozenAdobe?.status, "FROZEN");
    assert.equal(frozenAdobe?.cancellationMemo, memo);

    const receiptTx = afterCancel.transactions.find(
      (t) =>
        t.kind === "YIELD_SWEEP" && t.metadata?.cancellationMemo === memo
    );
    assert.ok(
      receiptTx && typeof receiptTx.metadata?.receiptId === "string",
      "Cancellation should emit a ledger transaction with receiptId and cancellationMemo"
    );
  });

  it("registers users in local SQLite, verifies password login, and manages session tokens", async () => {
    const db = new PayFairDatabase(":memory:");
    const service = new PayFairService({
      db,
      cardIssuer: new SandboxCardIssuerProvider(),
      stellar: new MockStellarProvider(),
      ai: new AIAgentProvider(),
      storage: new LocalStorageProvider(path.join(os.tmpdir(), "payfair-test-auth")),
    });
    const auth = new LocalAuthService(db, service);

    const created = await auth.signUp({
      name: "Adaeze Okonkwo",
      email: "adaeze@payeven.ng",
      password: "secret-password",
    });
    assert.ok(created.token.length >= 32);
    assert.equal(created.user.email, "adaeze@payeven.ng");
    assert.ok(created.user.vaultId.startsWith("vault_"));

    // New real users MUST start with a clean empty vault (no demo cards, ₦0 balance, no auto-wallet)
    const freshSnap = await service.getDashboardSnapshot(created.user.vaultId);
    assert.equal(freshSnap.cards.length, 0);
    assert.equal(freshSnap.tasks.length, 0);
    assert.equal(freshSnap.proposals.length, 0);
    assert.equal(freshSnap.vault.mainBalanceNgn, 0);
    assert.equal(freshSnap.vault.stellarPublicKey, "");

    // Second user gets a completely distinct isolated empty vault
    const userB = await auth.signUp({
      name: "Chinedu Test",
      email: "chinedu@payeven.ng",
      password: "secret-password-2",
    });
    assert.notEqual(userB.user.vaultId, created.user.vaultId);
    assert.equal((await service.getDashboardSnapshot(userB.user.vaultId)).cards.length, 0);

    // Session resolves user
    const me = await auth.getSessionUser(created.token);
    assert.equal(me?.id, created.user.id);

    // Duplicate email rejected
    await assert.rejects(
      async () =>
        (await auth.signUp({
          name: "Duplicate",
          email: "adaeze@payeven.ng",
          password: "secret-password",
        })),
      /already exists/i
    );

    // Wrong password rejected
    await assert.rejects(
      async () =>
        (await auth.login({
          email: "adaeze@payeven.ng",
          password: "wrong-password",
        })),
      /incorrect password/i
    );

    // Valid login succeeds and returns same vaultId
    const loggedIn = await auth.login({
      email: "adaeze@payeven.ng",
      password: "secret-password",
    });
    assert.equal(loggedIn.user.vaultId, created.user.vaultId);

    // Logout revokes token
    await auth.logout(loggedIn.token);
    assert.equal(await auth.getSessionUser(loggedIn.token), null);
  });

  it("understands greetings, mixed greetings and finance questions without a provider", async (t) => {
    const snapshot = await createTestService().createEmptyVault("Demo User");
    const network = t.mock.method(globalThis, "fetch", async () => { throw new Error("No provider expected"); });
    for (const greeting of ["hi Bob", "HI, Bob!", "Good morning Bob.", "Bob, hello"]) {
      const answer = await buildBobReplyAsync(greeting, snapshot);
      assert.match(answer.text, /Hi Demo! I’m Bob/);
    }
    assert.match((await buildBobReplyAsync("Hi Bob, calculate 24 x 4!", snapshot)).text, /96/);
    assert.match((await buildBobReplyAsync("calculate 24 check", snapshot)).text, /operation/);
    assert.match((await buildBobReplyAsync("Bob, what is 15% of ₦24,000?", snapshot)).text, /3,600/);
    const finance = await buildBobReplyAsync("Hi Bob, what is the difference between APR and APY?", snapshot);
    assert.match(finance.text, /borrowing cost.*compounding/);
    assert.deepEqual(finance.actions, []);
    assert.match((await buildBobReplyAsync("What is compound interest?", snapshot)).text, /interest already earned/);
    assert.match((await buildBobReplyAsync("How can I start saving?", snapshot)).text, /income/);
    assert.match((await buildBobReplyAsync("Review my subscriptions", snapshot)).text, /no active prepaid cards/);
    assert.match((await buildBobReplyAsync("Hi Bob what's my balance?", snapshot)).text, /available/);
    assert.equal(network.mock.callCount(), 0);
  });

  it("answers Bob’s coin capability and arithmetic questions without an AI provider", async () => {
    const service = createTestService();
    const snapshot = await service.createDemoVault("Chat Test");
    const purchase = await buildBobReplyAsync("Can u buy coins for me", snapshot);
    assert.match(purchase.text, /Yes, I can help you get started/i);
    assert.match(purchase.text, /Testnet tokens from a faucet/);
    assert.deepEqual(purchase.actions, []);

    const math = await buildBobReplyAsync("What is 12 times 4?", snapshot);
    assert.equal(math.text, "12 × 4 = 48.");
    const fallback = buildBobReply("Can birds sleep while flying?", snapshot);
    assert.match(fallback.text, /split a project budget or prepare a payout for review/i);
    assert.deepEqual(fallback.actions, []);
    assert.match(buildBobReply("What is my vault balance?", snapshot).text, /your vault holds/i);
  });

  it("offers an introduction, an airtime preview and an editable bill review", async () => {
    const service = createTestService();
    const snapshot = await service.createDemoVault("Bob Action Test");
    const intro = await buildBobReplyAsync("What’s your name and what can you help me with?", snapshot);
    assert.match(intro.text, /I’m Bob/);
    assert.ok(intro.actions.some((action) => action.kind === "cards"));
    const airtime = await buildBobReplyAsync("Can you pay for airtime?", snapshot);
    assert.match(airtime.text, /won’t send real airtime/);
    assert.deepEqual(airtime.actions, [{ label: "Preview airtime", kind: "airtime" }]);
    assert.equal(airtime.draft, undefined);
    const before = snapshot.tasks.length;
    const draft = await buildBobReplyAsync("Schedule a monthly bill of ₦25,000 for Airtel Home Wi-Fi", snapshot);
    assert.deepEqual(draft.actions, [{
      label: "Review bill draft", kind: "review_bill",
      bill: { title: "Airtel Home Wi-Fi", amountNgn: "25000", schedule: null },
    }]);
    const dated = await buildBobReplyAsync("Schedule a monthly bill of ₦25,000 for Airtel Home Wi-Fi on the 28th", snapshot);
    assert.deepEqual(dated.actions, [{
      label: "Review bill draft", kind: "review_bill",
      bill: { title: "Airtel Home Wi-Fi", amountNgn: "25000", schedule: "MONTHLY_28TH" },
    }]);
    assert.equal((await service.getDashboardSnapshot(snapshot.vault.id)).tasks.length, before);
  });

  it("routes ordinary questions to the model without attaching account data", async (t) => {
    const service = createTestService();
    const snapshot = await service.createDemoVault("Private Test Name");
    const previous = process.env.OPENAI_API_KEY;
    const previousBase = process.env.OPENAI_API_BASE;
    process.env.OPENAI_API_BASE = "https://api.openai.com/v1";
    process.env.OPENAI_API_KEY = "synthetic-test-key";
    t.after(() => {
      if (previousBase === undefined) delete process.env.OPENAI_API_BASE;
      else process.env.OPENAI_API_BASE = previousBase;
      if (previous === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = previous;
    });
    const request = t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
      assert.match(url, /api\.openai\.com/);
      const input = JSON.parse(String(init.body));
      assert.equal(input.messages.at(-1).content, "What is the capital of Nigeria?");
      assert.doesNotMatch(init.body as string, /Private Test Name|availableMainBalanceNgn|cardAllocationsNgn/);
      return Response.json({ choices: [{ message: { content: "Abuja is the capital of Nigeria." } }] });
    });
    const reply = await buildBobReplyAsync("What is the capital of Nigeria?", snapshot);
    assert.equal(reply.text, "Abuja is the capital of Nigeria.");
    assert.deepEqual(reply.actions, []);
    assert.equal(request.mock.callCount(), 1);
  });

  it("supports multiple approved merchants per prepaid card and answers timezone-grounded Bob date queries", async () => {
    const service = createTestService();
    const initial = await service.createDemoVault("Test Builder");

    const afterCreate = await service.createSubCard(initial.vault.id, {
      label: "Entertainment",
      category: "SUBSCRIPTION",
      linkedService: "Netflix",
      allowedMerchants: ["Netflix", "Spotify"],
      tag: "Entertainment",
      monthlyBudgetNgn: 12_000,
      initialAllocationNgn: 12_000,
      inactivityThresholdDays: 14,
      autoSweepEnabled: true,
    });

    const entCard = afterCreate.cards.find((c) => c.label === "Entertainment");
    assert.ok(entCard);
    assert.deepEqual(entCard.allowedMerchants, ["Netflix", "Spotify"]);

    const afterUpdate = await service.updateCardMerchants(
      initial.vault.id,
      entCard.id,
      ["Netflix", "Spotify", "YouTube Premium"]
    );
    const updatedCard = afterUpdate.cards.find((c) => c.id === entCard.id);
    assert.deepEqual(updatedCard?.allowedMerchants, [
      "Netflix",
      "Spotify",
      "YouTube Premium",
    ]);

    const dateReply = buildBobReply(
      "What is today's date?",
      afterUpdate,
      "Africa/Lagos"
    );
    assert.match(dateReply.text, /Today is /);
    assert.match(dateReply.text, /Africa\/Lagos/);
  });
});

async function paymentFixture() {
  const service = createTestService();
  const id = (await service.createEmptyVault("Test")).vault.id;
  const bill = async (title: string, tag = "Bills", amountNgn = 4500) => {
    const state = await service.createTask(id, {
      title, tag, taskType: "RECURRING_BILL", schedule: "ONE_TIME",
      recipients: [{ name: "Test recipient", identifier: "0123456789", amountNgn }],
    });
    return state.tasks.find(t => t.title === title)!.id;
  };
  return {service, id, bill};
}

it("queues once, rolls back insufficient funds and prevents duplicate approvals", async () => {
  const {service, id, bill} = await paymentFixture();
  const task = await bill("Spotify");
  await Promise.all([service.triggerTask(id, task), service.triggerTask(id, task)]);
  const queued = await service.getDashboardSnapshot(id);
  assert.equal(queued.proposals.length, 1);
  const request = queued.proposals[0].id;
  await assert.rejects(service.approveProposal(id, request), /Insufficient/);
  const funded = await service.fundMainVault(id, 10000);
  assert.equal(funded.proposals[0].status, "PENDING_APPROVAL");
  await Promise.all([service.approveProposal(id, request), service.approveProposal(id, request)]);
  const result = await service.rejectProposal(id, request);
  assert.equal(result.proposals[0].status, "APPROVED");
  assert.equal(result.vault.mainBalanceNgn, 5500);
  assert.equal(result.transactions.filter(tx => tx.metadata?.proposalId === request).length, 1);
  await assert.rejects(service.triggerTask(id, task), /active/);
});

it("respects Turbo categories and serialises competing payments against the monthly cap", async () => {
  const {service, id, bill} = await paymentFixture();
  await service.fundMainVault(id, 25000);
  await service.signTurboAgreement(id, {signerName:"Test User", allowedTags:["Bills"], maxPerTxNgn:5000, maxMonthlyNgn:7000});
  const other = await bill("Music", "Subscriptions");
  const queued = await service.triggerTask(id, other);
  assert.equal(queued.mode, "QUEUED_FOR_APPROVAL");
  await service.rejectProposal(id, queued.snapshot.proposals[0].id);
  await service.approveProposal(id, queued.snapshot.proposals[0].id);
  const a = await bill("Internet");
  const b = await bill("Electricity");
  const runs = await Promise.all([service.triggerTask(id, a),service.triggerTask(id, b)]);
  assert.deepEqual(runs.map(r => r.mode).sort(), ["EXECUTED", "QUEUED_FOR_APPROVAL"]);
  assert.equal((await service.getDashboardSnapshot(id)).vault.mainBalanceNgn, 20500);
});

it("retires a deleted bill and keeps a payment if receipt export fails", async (t) => {
  const {service, id, bill} = await paymentFixture();
  const task = await bill("Old bill");
  await service.triggerTask(id, task);
  const deleted = await service.deleteTask(id, task);
  assert.ok(!deleted.proposals.some(p => p.status === "PENDING_APPROVAL"));
  await service.fundMainVault(id, 10000);
  const queued = await service.triggerTask(id, await bill("New bill"));
  const proposal = queued.snapshot.proposals.find(p => p.status === "PENDING_APPROVAL")!;
  t.mock.method(LocalStorageProvider.prototype, "putJsonReceipt", async () => { throw new Error("offline"); });
  await service.approveProposal(id, proposal.id);
  const retry = await service.approveProposal(id, proposal.id);
  assert.equal(retry.vault.mainBalanceNgn, 5500);
  assert.equal(retry.transactions.find(tx => tx.metadata?.proposalId === proposal.id)?.metadata?.receiptUrl, null);
});

it("stores normalised usernames and prevents a case-only duplicate", async () => {
  const db = new PayFairDatabase(":memory:");
  const svc = new PayFairService({ db, cardIssuer:new SandboxCardIssuerProvider(), stellar:new MockStellarProvider(), ai:new AIAgentProvider(), storage:new LocalStorageProvider(os.tmpdir()) });
  const auth = new LocalAuthService(db,svc,"");
  const input={name:"Username test", username:"New_User",email:"first@example.test",password:"Sample-12!"};
  const result=await auth.signUp(input);
  assert.equal((await db.db.prepare("SELECT username FROM users WHERE id = ?").get(result.user.id))?.username,"new_user");
  await assert.rejects(auth.signUp({...input,email:"second@example.test",username:"NEW_USER"}),/already taken/);
  await db.close();
});
