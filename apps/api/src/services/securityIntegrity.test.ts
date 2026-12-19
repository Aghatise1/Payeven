import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import express from "express";
import { Keypair } from "@stellar/stellar-sdk";
import { PayFairDatabase } from "../db/database.js";
import { AIAgentProvider } from "../providers/aiAgent.js";
import { createCardIssuerProvider } from "../providers/cardIssuer.js";
import { StellarTestnetProvider } from "../providers/stellar.js";
import { DatabaseStorageProvider, LocalStorageProvider } from "../providers/storage.js";
import { createPayFairRouter } from "../routes/payfairRoutes.js";
import { hashSessionToken, isHashedSessionToken, LocalAuthService } from "./authService.js";
import { MultiWalletService } from "./multiWalletService.js";
import { PayFairService } from "./payfairService.js";
import {
  chainSecretAad,
  decryptWalletSecret,
  encryptWalletSecret,
  isEncryptedWalletSecret,
  migratePlaintextWalletSecrets,
  vaultSecretAad,
  verifyWalletEncryptionKeyConfiguration,
} from "./secretVault.js";
import {
  blake2b256,
  deriveEvmAddressFromSecret,
  keccak256,
  verifyChainAddressIntegrity,
} from "./walletCrypto.js";

async function startTestServer() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "payeven-sec-"));
  const db = new PayFairDatabase(":memory:");
  const receiptsDir = path.join(tmpDir, "receipts");
  const storage = new LocalStorageProvider(receiptsDir);
  const service = new PayFairService({
    db,
    cardIssuer: createCardIssuerProvider(),
    stellar: new StellarTestnetProvider(),
    ai: new AIAgentProvider(),
    storage,
  });
  const auth = new LocalAuthService(db, service, "");
  const multiWallet = new MultiWalletService(db, service);

  const app = express();
  app.use(express.json());
  app.use("/api", createPayFairRouter(service, path.join(tmpDir, "receipts"), auth, multiWallet));
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(400).json({ error: err instanceof Error ? err.message : "Error" });
  });

  const server = await new Promise<import("node:http").Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Failed to bind test server");
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    baseUrl,
    db,
    auth,
    service,
    multiWallet,
    storage,
    receiptsDir: path.join(tmpDir, "receipts"),
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

async function signupAndUnlock(
  baseUrl: string,
  auth: LocalAuthService,
  email: string,
  name: string
) {
  const signed = await auth.signUp({ name, email, password: "Password123!" });
  await auth.setupPin(signed.user.id, "2468", 15);
  await auth.unlockSession(signed.token);
  return { ...signed, headers: { Authorization: `Bearer ${signed.token}` } };
}

test("blocks unauthenticated and authenticated POST /api/vault/demo when auth is enabled", async () => {
  const env = await startTestServer();
  try {
    const unauth = await fetch(`${env.baseUrl}/api/vault/demo`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ displayName: "Intruder" }),
    });
    assert.equal(unauth.status, 401);

    const user = await signupAndUnlock(env.baseUrl, env.auth, "alice@example.com", "Alice");
    const authed = await fetch(`${env.baseUrl}/api/vault/demo`, {
      method: "POST",
      headers: { ...user.headers, "Content-Type": "application/json" },
      body: JSON.stringify({ displayName: "Second Vault" }),
    });
    assert.equal(authed.status, 403);
  } finally {
    await env.close();
  }
});

test("enforces auth, PIN unlock, and cross-account vault ownership on receipt retrieval", async () => {
  const env = await startTestServer();
  try {
    const alice = await signupAndUnlock(env.baseUrl, env.auth, "alice-rec@example.com", "Alice");
    const bob = await signupAndUnlock(env.baseUrl, env.auth, "bob-rec@example.com", "Bob");

    // 1. Receipt with vaultId in JSON (new format)
    const ownedReceipt = await env.storage.putJsonReceipt("batch_alice_001.json", {
      vaultId: alice.user.vaultId,
      title: "Alice Electricity",
      totalAmountNgn: 15_000,
    });

    // Unauthenticated -> 401
    const rUnauth = await fetch(`${env.baseUrl}${ownedReceipt.url}`);
    assert.equal(rUnauth.status, 401);

    // Cross-account (Bob requesting Alice's receipt) -> 403
    const rBob = await fetch(`${env.baseUrl}${ownedReceipt.url}`, { headers: bob.headers });
    assert.equal(rBob.status, 403);

    // Legitimate owner (Alice) -> 200 + private no-store
    const rAlice = await fetch(`${env.baseUrl}${ownedReceipt.url}`, { headers: alice.headers });
    assert.equal(rAlice.status, 200);
    assert.equal(rAlice.headers.get("cache-control"), "private, no-store");
    const body = (await rAlice.json()) as { vaultId: string; title: string };
    assert.equal(body.vaultId, alice.user.vaultId);
    assert.equal(body.title, "Alice Electricity");

    // Locked PIN session -> 423
    const freshLogin = await env.auth.login({ email: "alice-rec@example.com", password: "Password123!" });
    const rLocked = await fetch(`${env.baseUrl}${ownedReceipt.url}`, {
      headers: { Authorization: `Bearer ${freshLogin.token}` },
    });
    assert.equal(rLocked.status, 423);

    // 2. Legacy receipt without vaultId in JSON, verified via ledger_transactions ownership
    const legacyReceipt = await env.storage.putJsonReceipt("legacy_alice_002.json", {
      title: "Legacy Receipt",
      totalAmountNgn: 5_000,
    });
    await env.db.db
      .prepare(
        `INSERT INTO ledger_transactions (id, vault_id, kind, title, amount_ngn, amount_xlm, tag, status, stellar_tx_hash, metadata_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        "tx_legacy_1",
        alice.user.vaultId,
        "TASK_BATCH_PAYOUT",
        "Legacy Receipt",
        5_000,
        0,
        "Utilities",
        "SIMULATED",
        null,
        JSON.stringify({ receiptUrl: legacyReceipt.url }),
        new Date().toISOString()
      );

    const rLegacyOwner = await fetch(`${env.baseUrl}${legacyReceipt.url}`, { headers: alice.headers });
    assert.equal(rLegacyOwner.status, 200);
    const rLegacyOther = await fetch(`${env.baseUrl}${legacyReceipt.url}`, { headers: bob.headers });
    assert.equal(rLegacyOther.status, 403);

    // 3. Invalid filename rejected
    const rBad = await fetch(`${env.baseUrl}/api/media/receipts/not-a-json.txt`, { headers: alice.headers });
    assert.equal(rBad.status, 400);
  } finally {
    await env.close();
  }
});

test("hashes new session tokens and safely migrates legacy plaintext sessions", async () => {
  const env = await startTestServer();
  try {
    const signed = await env.auth.signUp({
      name: "Session User",
      email: "session@example.com",
      password: "Password123!",
    });

    // Stored token in DB must be hashed, never raw bearer token
    const storedRow = (await env.db.db
      .prepare("SELECT token FROM sessions WHERE user_id = ?")
      .get(signed.user.id)) as { token: string } | undefined;
    assert.ok(storedRow);
    assert.notEqual(storedRow.token, signed.token);
    assert.ok(isHashedSessionToken(storedRow.token));
    assert.equal(storedRow.token, hashSessionToken(signed.token));

    // Insert a legacy plaintext session row directly
    const legacyRawToken = "legacy_plaintext_token_0123456789abcdef0123456789abcdef";
    const futureIso = new Date(Date.now() + 86_400_000).toISOString();
    await env.db.db
      .prepare("INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
      .run(legacyRawToken, signed.user.id, new Date().toISOString(), futureIso);

    // Reading via getSessionUser succeeds AND upgrades row in-place
    const resolved = await env.auth.getSessionUser(legacyRawToken);
    assert.equal(resolved?.id, signed.user.id);

    const upgraded = (await env.db.db
      .prepare("SELECT token FROM sessions WHERE token = ?")
      .get(hashSessionToken(legacyRawToken))) as { token: string } | undefined;
    assert.ok(upgraded, "Legacy session token should be migrated to sha256 hash");

    const stillPlain = await env.db.db
      .prepare("SELECT token FROM sessions WHERE token = ?")
      .get(legacyRawToken);
    assert.equal(stillPlain, undefined);

    // Bulk migration upgrades idle legacy sessions without breaking lookup
    const idleLegacy = "idle_legacy_token_abcdef0123456789abcdef0123456789abcdef";
    await env.db.db
      .prepare("INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
      .run(idleLegacy, signed.user.id, new Date().toISOString(), futureIso);
    const migratedCount = await env.auth.migrateLegacySessions();
    assert.equal(migratedCount, 1);
    assert.equal((await env.auth.getSessionUser(idleLegacy))?.id, signed.user.id);

    // Logout deletes hashed session cleanly
    await env.auth.logout(idleLegacy);
    assert.equal(await env.auth.getSessionUser(idleLegacy), null);
  } finally {
    await env.close();
  }
});

test("encrypts stored wallet secrets with AES-256-GCM, blocks AAD transplant, and migrates plaintext rows", async () => {
  const prevKey = process.env.PAYEVEN_WALLET_ENCRYPTION_KEY;
  const prevFallback = process.env.PAYEVEN_WALLET_ENCRYPTION_PREVIOUS_KEYS;
  const keyA = "11".repeat(32);
  const keyB = "22".repeat(32);
  process.env.PAYEVEN_WALLET_ENCRYPTION_KEY = keyA;
  delete process.env.PAYEVEN_WALLET_ENCRYPTION_PREVIOUS_KEYS;

  const env = await startTestServer();
  try {
    const user = await env.auth.signUp({
      name: "Vault Crypto",
      email: "crypto@example.com",
      password: "Password123!",
    });
    await env.multiWallet.createUnifiedWallet(user.user.vaultId);

    // 1. Vault Stellar secrets must be encrypted at rest
    const vaultRow = (await env.db.db
      .prepare("SELECT stellar_public_key, stellar_secret_key, yield_vault_secret_key FROM vaults WHERE id = ?")
      .get(user.user.vaultId)) as {
      stellar_public_key: string;
      stellar_secret_key: string;
      yield_vault_secret_key: string;
    };
    assert.ok(isEncryptedWalletSecret(vaultRow.stellar_secret_key));
    assert.ok(isEncryptedWalletSecret(vaultRow.yield_vault_secret_key));
    assert.ok(!vaultRow.stellar_secret_key.startsWith("S"));

    // Recovery still decrypts cleanly
    const recovery = await env.service.getTestnetWalletRecovery(user.user.vaultId);
    assert.equal(Keypair.fromSecret(recovery.secretKey).publicKey(), vaultRow.stellar_public_key);

    // 2. Cross-vault AAD transplant fails authentication
    assert.throws(() => {
      decryptWalletSecret(vaultRow.stellar_secret_key, vaultSecretAad("vault_other", "stellar"));
    });

    // 3. Key rotation decrypts old ciphertext with previous key
    process.env.PAYEVEN_WALLET_ENCRYPTION_KEY = keyB;
    process.env.PAYEVEN_WALLET_ENCRYPTION_PREVIOUS_KEYS = keyA;
    const rotatedRecovery = await env.service.getTestnetWalletRecovery(user.user.vaultId);
    assert.equal(rotatedRecovery.secretKey, recovery.secretKey);

    // 4. Plaintext migration upgrades legacy rows idempotently
    const legacyKp = Keypair.random();
    await env.db.db
      .prepare("UPDATE vaults SET stellar_public_key = ?, stellar_secret_key = ? WHERE id = ?")
      .run(legacyKp.publicKey(), legacyKp.secret(), user.user.vaultId);
    const res = await migratePlaintextWalletSecrets(env.db);
    assert.equal(res.vaultsMigrated, 1);

    const after = (await env.db.db
      .prepare("SELECT stellar_secret_key FROM vaults WHERE id = ?")
      .get(user.user.vaultId)) as { stellar_secret_key: string };
    assert.ok(isEncryptedWalletSecret(after.stellar_secret_key));
    assert.equal(
      decryptWalletSecret(after.stellar_secret_key, vaultSecretAad(user.user.vaultId, "stellar")),
      legacyKp.secret()
    );
  } finally {
    await env.close();
    if (prevKey === undefined) delete process.env.PAYEVEN_WALLET_ENCRYPTION_KEY;
    else process.env.PAYEVEN_WALLET_ENCRYPTION_KEY = prevKey;
    if (prevFallback === undefined) delete process.env.PAYEVEN_WALLET_ENCRYPTION_PREVIOUS_KEYS;
    else process.env.PAYEVEN_WALLET_ENCRYPTION_PREVIOUS_KEYS = prevFallback;
  }
});

test("derives cryptographically valid addresses (Keccak-256, BLAKE2b-256), blocks invalid funding, and preserves legacy balances", async () => {
  // Official test vectors
  assert.equal(
    keccak256(Buffer.from("", "utf8")).toString("hex"),
    "c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470"
  );
  assert.equal(
    deriveEvmAddressFromSecret("0x" + "00".repeat(31) + "01"),
    "0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf"
  );
  assert.equal(
    blake2b256(Buffer.from("", "utf8")).toString("hex"),
    "0e5751c026e543b2e8ab2eb06099daa1d1e5df47778f7787faab45cdf12fe3a8"
  );
  assert.equal(
    blake2b256(Buffer.from("abc", "utf8")).toString("hex"),
    "bddd813c634239723171ef3fee98579b94964e3bb1cb3e427262c8c068d52319"
  );

  const env = await startTestServer();
  try {
    const user = await env.auth.signUp({
      name: "Wallet Valid",
      email: "wallet-valid@example.com",
      password: "Password123!",
    });
    const portfolio = await env.multiWallet.createUnifiedWallet(user.user.vaultId);

    // EVM, Solana, Sui, and Stellar must all be cryptographically valid and encrypted
    const rows = (await env.db.db
      .prepare("SELECT chain_id, family, address, secret_key FROM wallet_chains WHERE vault_id = ?")
      .all(user.user.vaultId)) as unknown as Array<{
      chain_id: string;
      family: "STELLAR" | "EVM" | "SVM" | "TON" | "MOVE";
      address: string;
      secret_key: string | null;
    }>;

    const byId = new Map(rows.map((r) => [r.chain_id, r]));
    for (const id of ["ethereum", "base", "polygon", "solana", "sui"]) {
      const row = byId.get(id)!;
      assert.ok(isEncryptedWalletSecret(row.secret_key), `${id} secret must be encrypted`);
      const plain = decryptWalletSecret(row.secret_key, chainSecretAad(user.user.vaultId, id));
      assert.ok(
        verifyChainAddressIntegrity(row.family, row.address, plain),
        `${id} address must match derived public key`
      );
    }

    // TON must not generate a fake random 0Q... address and must block funding
    const tonChain = portfolio.chains.find((c) => c.chainId === "ton")!;
    assert.equal(tonChain.address, "");
    assert.equal(tonChain.faucetUrl, "");
    await assert.rejects(
      () => env.multiWallet.requestChainFaucet(user.user.vaultId, "ton"),
      /not cryptographically verifiable/i
    );

    // Preserve a legacy row that has a non-zero balance, while blocking funding to its invalid address
    const fakeLegacyAddr = "0x1111111111111111111111111111111111111111";
    await env.db.db
      .prepare(
        "UPDATE wallet_chains SET address = ?, secret_key = ?, balance_native = 0.5, balance_usd = 1600 WHERE vault_id = ? AND chain_id = 'ethereum'"
      )
      .run(
        fakeLegacyAddr,
        encryptWalletSecret("0x" + "22".repeat(32), chainSecretAad(user.user.vaultId, "ethereum")),
        user.user.vaultId
      );

    const preserved = await env.multiWallet.createUnifiedWallet(user.user.vaultId);
    const ethAfter = preserved.chains.find((c) => c.chainId === "ethereum")!;
    assert.equal(ethAfter.address, fakeLegacyAddr);
    assert.equal(ethAfter.balanceNative, 0.5);
    assert.equal(ethAfter.faucetUrl, "");
    await assert.rejects(
      () => env.multiWallet.requestChainFaucet(user.user.vaultId, "ethereum"),
      /not cryptographically verifiable/i
    );
  } finally {
    await env.close();
  }
});

test("detects missing or wrong production encryption keys before modifying any database rows", async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevKey = process.env.PAYEVEN_WALLET_ENCRYPTION_KEY;
  const prevFallback = process.env.PAYEVEN_WALLET_ENCRYPTION_PREVIOUS_KEYS;

  const db = new PayFairDatabase(":memory:");
  try {
    const keyCorrect = "aa".repeat(32);
    const keyWrong = "bb".repeat(32);
    const kp1 = Keypair.random();
    const kp2 = Keypair.random();
    const now = new Date().toISOString();

    process.env.PAYEVEN_WALLET_ENCRYPTION_KEY = keyCorrect;
    delete process.env.PAYEVEN_WALLET_ENCRYPTION_PREVIOUS_KEYS;

    // Vault 1: already encrypted with keyCorrect
    await db.db
      .prepare(
        `INSERT INTO vaults (id, display_name, wallet_mode, stellar_public_key, stellar_secret_key, yield_vault_public_key, yield_vault_secret_key, main_balance_ngn, yield_balance_ngn, yield_apy, total_saved_ngn, autonomy_mode, turbo_policy_json, created_at)
         VALUES (?, ?, 'DEMO_FRIENDBOT', ?, ?, ?, ?, 10000, 0, 14.5, 0, 'ASK_FIRST', NULL, ?)`
      )
      .run(
        "vault_enc",
        "Encrypted User",
        kp1.publicKey(),
        encryptWalletSecret(kp1.secret(), vaultSecretAad("vault_enc", "stellar")),
        kp1.publicKey(),
        encryptWalletSecret(kp1.secret(), vaultSecretAad("vault_enc", "yield")),
        now
      );

    // Vault 2: still plaintext (waiting for migration)
    await db.db
      .prepare(
        `INSERT INTO vaults (id, display_name, wallet_mode, stellar_public_key, stellar_secret_key, yield_vault_public_key, yield_vault_secret_key, main_balance_ngn, yield_balance_ngn, yield_apy, total_saved_ngn, autonomy_mode, turbo_policy_json, created_at)
         VALUES (?, ?, 'DEMO_FRIENDBOT', ?, ?, ?, ?, 20000, 0, 14.5, 0, 'ASK_FIRST', NULL, ?)`
      )
      .run("vault_plain", "Plaintext User", kp2.publicKey(), kp2.secret(), kp2.publicKey(), kp2.secret(), now);

    // 1. Missing key in production must fail BEFORE modifying vault_plain
    process.env.NODE_ENV = "production";
    delete process.env.PAYEVEN_WALLET_ENCRYPTION_KEY;
    await assert.rejects(
      () => migratePlaintextWalletSecrets(db),
      /PAYEVEN_WALLET_ENCRYPTION_KEY is required in production/i
    );
    const afterMissing = (await db.db
      .prepare("SELECT stellar_secret_key FROM vaults WHERE id = 'vault_plain'")
      .get()) as { stellar_secret_key: string };
    assert.equal(afterMissing.stellar_secret_key, kp2.secret(), "Plaintext row must remain untouched when key is missing");

    // 2. Wrong key in production must fail preflight BEFORE modifying vault_plain
    process.env.PAYEVEN_WALLET_ENCRYPTION_KEY = keyWrong;
    await assert.rejects(
      () => verifyWalletEncryptionKeyConfiguration(db),
      /cannot decrypt existing vault secret/i
    );
    await assert.rejects(
      () => migratePlaintextWalletSecrets(db),
      /cannot decrypt existing vault secret/i
    );
    const afterWrong = (await db.db
      .prepare("SELECT stellar_secret_key FROM vaults WHERE id = 'vault_plain'")
      .get()) as { stellar_secret_key: string };
    assert.equal(afterWrong.stellar_secret_key, kp2.secret(), "Plaintext row must remain untouched when wrong key is configured");

    // 3. Correct key (or rotated key with previous key) succeeds and migrates vault_plain cleanly
    process.env.PAYEVEN_WALLET_ENCRYPTION_KEY = keyWrong;
    process.env.PAYEVEN_WALLET_ENCRYPTION_PREVIOUS_KEYS = keyCorrect;
    const migrated = await migratePlaintextWalletSecrets(db);
    assert.equal(migrated.vaultsMigrated, 1);
    const afterOk = (await db.db
      .prepare("SELECT stellar_secret_key FROM vaults WHERE id = 'vault_plain'")
      .get()) as { stellar_secret_key: string };
    assert.ok(isEncryptedWalletSecret(afterOk.stellar_secret_key));
    assert.equal(
      decryptWalletSecret(afterOk.stellar_secret_key, vaultSecretAad("vault_plain", "stellar")),
      kp2.secret()
    );
  } finally {
    await db.close();
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevKey === undefined) delete process.env.PAYEVEN_WALLET_ENCRYPTION_KEY;
    else process.env.PAYEVEN_WALLET_ENCRYPTION_KEY = prevKey;
    if (prevFallback === undefined) delete process.env.PAYEVEN_WALLET_ENCRYPTION_PREVIOUS_KEYS;
    else process.env.PAYEVEN_WALLET_ENCRYPTION_PREVIOUS_KEYS = prevFallback;
  }
});

test("handles concurrent and interrupted encryption and session migrations without double-processing", async () => {
  const env = await startTestServer();
  try {
    const user = await env.auth.signUp({
      name: "Concurrent User",
      email: "concurrent@example.com",
      password: "Password123!",
    });
    const kp = Keypair.random();
    await env.db.db
      .prepare("UPDATE vaults SET stellar_public_key = ?, stellar_secret_key = ?, yield_vault_secret_key = ? WHERE id = ?")
      .run(kp.publicKey(), kp.secret(), kp.secret(), user.user.vaultId);

    const legacyTokens = [
      "legacy_concurrent_token_1_0123456789abcdef0123456789abcdef",
      "legacy_concurrent_token_2_0123456789abcdef0123456789abcdef",
    ];
    const futureIso = new Date(Date.now() + 86_400_000).toISOString();
    for (const tok of legacyTokens) {
      await env.db.db
        .prepare("INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
        .run(tok, user.user.id, new Date().toISOString(), futureIso);
    }

    // Simulate concurrent startups racing on both migrations
    await Promise.all([
      migratePlaintextWalletSecrets(env.db),
      migratePlaintextWalletSecrets(env.db),
      env.auth.migrateLegacySessions(),
      env.auth.migrateLegacySessions(),
    ]);

    // Wallet secret must be encrypted exactly once and decrypt to original key
    const v = (await env.db.db
      .prepare("SELECT stellar_secret_key FROM vaults WHERE id = ?")
      .get(user.user.vaultId)) as { stellar_secret_key: string };
    assert.ok(isEncryptedWalletSecret(v.stellar_secret_key));
    const decrypted = decryptWalletSecret(v.stellar_secret_key, vaultSecretAad(user.user.vaultId, "stellar"));
    assert.equal(decrypted, kp.secret());

    // All legacy tokens must be hashed once (not double-hashed) and remain valid
    for (const tok of legacyTokens) {
      const resolved = await env.auth.getSessionUser(tok);
      assert.equal(resolved?.id, user.user.id);
      const stored = await env.db.db
        .prepare("SELECT token FROM sessions WHERE token = ?")
        .get(hashSessionToken(tok));
      assert.ok(stored);
    }
  } finally {
    await env.close();
  }
});

test("preserves accounts, balances, wallet addresses, PINs, and DB-backed receipts across migration and restart", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "payeven-restart-"));
  const dbPath = path.join(tmpDir, "payeven.sqlite");
  const receiptsDir = path.join(tmpDir, "receipts");
  const prevKey = process.env.PAYEVEN_WALLET_ENCRYPTION_KEY;
  process.env.PAYEVEN_WALLET_ENCRYPTION_KEY = "cc".repeat(32);

  try {
    // --- Boot 1: Create account, fund balance, create wallet, set PIN, write DB receipt + legacy plaintext rows ---
    const db1 = new PayFairDatabase(dbPath);
    const storage1 = new DatabaseStorageProvider(db1, receiptsDir);
    const service1 = new PayFairService({
      db: db1,
      cardIssuer: createCardIssuerProvider(),
      stellar: new StellarTestnetProvider(),
      ai: new AIAgentProvider(),
      storage: storage1,
    });
    const auth1 = new LocalAuthService(db1, service1, "");
    const multi1 = new MultiWalletService(db1, service1);

    const alice = await auth1.signUp({
      name: "Restart Alice",
      email: "restart-alice@example.com",
      password: "Password123!",
    });
    const bob = await auth1.signUp({
      name: "Restart Bob",
      email: "restart-bob@example.com",
      password: "Password123!",
    });

    await auth1.setupPin(alice.user.id, "4321", 15);
    await auth1.setupPin(bob.user.id, "1234", 15);
    await service1.fundMainVault(alice.user.vaultId, 150_000);
    const portfolioBefore = await multi1.createUnifiedWallet(alice.user.vaultId);
    const recoveryBefore = await service1.getTestnetWalletRecovery(alice.user.vaultId);

    // Write a persistent DB-backed receipt
    const storedReceipt = await storage1.putJsonReceipt("restart_receipt_001.json", {
      vaultId: alice.user.vaultId,
      title: "Restart Persistence Test",
      totalAmountNgn: 12_500,
    });
    assert.equal(storedReceipt.provider, "database");

    // Simulate a legacy plaintext session + legacy plaintext stellar key before restart
    const legacySessionToken = "restart_legacy_session_token_0123456789abcdef0123456789ab";
    await db1.db
      .prepare("INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
      .run(legacySessionToken, alice.user.id, new Date().toISOString(), new Date(Date.now() + 86_400_000).toISOString());
    await db1.db
      .prepare("UPDATE vaults SET stellar_secret_key = ? WHERE id = ?")
      .run(recoveryBefore.secretKey, alice.user.vaultId);

    await db1.close();
    // Wipe local receipts directory to simulate Render ephemeral disk loss on redeploy
    fs.rmSync(receiptsDir, { recursive: true, force: true });

    // --- Boot 2: Reopen same DB, run preflight + migrations, and verify full survival ---
    const db2 = new PayFairDatabase(dbPath);
    await verifyWalletEncryptionKeyConfiguration(db2);
    const storage2 = new DatabaseStorageProvider(db2, receiptsDir);
    const service2 = new PayFairService({
      db: db2,
      cardIssuer: createCardIssuerProvider(),
      stellar: new StellarTestnetProvider(),
      ai: new AIAgentProvider(),
      storage: storage2,
    });
    const auth2 = new LocalAuthService(db2, service2, "");
    const multi2 = new MultiWalletService(db2, service2);

    await migratePlaintextWalletSecrets(db2);
    await auth2.migrateLegacySessions();

    const app = express();
    app.use(express.json());
    app.use("/api", createPayFairRouter(service2, receiptsDir, auth2, multi2, undefined, undefined, undefined, storage2));
    const server = await new Promise<import("node:http").Server>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("Failed to bind restart test server");
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      // Pre-existing legacy session token still authenticates & PIN still works
      const resolvedUser = await auth2.getSessionUser(legacySessionToken);
      assert.equal(resolvedUser?.id, alice.user.id);
      assert.equal(await auth2.verifyPin(alice.user.id, "4321"), true);
      await auth2.unlockSession(legacySessionToken);
      await auth2.unlockSession(bob.token);

      // Exact balance, wallet addresses, and decrypted recovery secret survive restart
      const snapAfter = await service2.getDashboardSnapshot(alice.user.vaultId);
      assert.equal(snapAfter.vault.mainBalanceNgn, 150_000);
      assert.equal(snapAfter.vault.stellarPublicKey, portfolioBefore.primaryStellarAddress);

      const portfolioAfter = await multi2.getPortfolio(alice.user.vaultId);
      assert.equal(portfolioAfter.primaryEvmAddress, portfolioBefore.primaryEvmAddress);

      const recoveryAfter = await service2.getTestnetWalletRecovery(alice.user.vaultId);
      assert.equal(recoveryAfter.secretKey, recoveryBefore.secretKey);

      // DB-backed receipt survives ephemeral disk wipe for Alice, remains forbidden for Bob
      const rAlice = await fetch(`${baseUrl}${storedReceipt.url}`, {
        headers: { Authorization: `Bearer ${legacySessionToken}` },
      });
      assert.equal(rAlice.status, 200);
      const receiptJson = (await rAlice.json()) as { title: string; totalAmountNgn: number };
      assert.equal(receiptJson.title, "Restart Persistence Test");
      assert.equal(receiptJson.totalAmountNgn, 12_500);

      const rBob = await fetch(`${baseUrl}${storedReceipt.url}`, {
        headers: { Authorization: `Bearer ${bob.token}` },
      });
      assert.equal(rBob.status, 403);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await db2.close();
    }
  } finally {
    if (prevKey === undefined) delete process.env.PAYEVEN_WALLET_ENCRYPTION_KEY;
    else process.env.PAYEVEN_WALLET_ENCRYPTION_KEY = prevKey;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
