import assert from "node:assert/strict";
import { test } from "node:test";
import { Account, Asset, BASE_FEE, Keypair, Networks, Operation, StrKey, Transaction, TransactionBuilder, nativeToScVal, scValToNative, xdr } from "@stellar/stellar-sdk";
import type { StellarAllowanceState, StellarAllowanceTerms, StellarPreparedAllowance } from "@payfair/shared";
import { allowanceOperation, constructorTerms, contractIdFor, decodeAllowance, formatXlmUnits, NATIVE_ASSET, StellarAllowanceService, validateAllowanceTerms, verifySignedAllowance, xlmUnits } from "./stellarAllowanceService.js";
import { stellarAllowanceReply } from "./stellarAllowanceIntent.js";
import { PayFairDatabase } from "../db/database.js";
import { DatabaseStorageProvider } from "../providers/storage.js";

const owner = Keypair.random();
const agent = Keypair.random();
const recipient = Keypair.random();
const wasmHash = "195330305033beb6abb0441dbd4b2529761991c20ca618ea2a02995557dd8328";
const now = Math.floor(Date.now() / 1000);
const terms: StellarAllowanceTerms = {
  owner: owner.publicKey(), agent: agent.publicKey(), recipient: recipient.publicKey(),
  paymentAmount: "1.0000001", totalBudget: "10", firstDue: now + 300, intervalSeconds: 86_400, expiresAt: now + 90 * 86_400,
};
const contractId = contractIdFor(terms.owner, Buffer.alloc(32, 9));
const state: StellarAllowanceState = {
  ...terms, contractId, balance: "10", spent: "0", nextDue: now - 5, nextSequence: "1", revoked: false,
};

test("Bob only opens allowance reviews for explicit Stellar recurring payment requests", () => {
  const reply = stellarAllowanceReply(`Pay 2.5 XLM to ${terms.recipient} every 7 days`);
  assert.deepEqual(reply?.actions[0], { kind: "stellar_allowance", label: "Review Stellar allowance", draft: {
    paymentAmount: "2.5", recipient: terms.recipient, intervalDays: 7,
  } });
  assert.equal(stellarAllowanceReply("What is the price of XLM?"), null);
  assert.equal(stellarAllowanceReply("Send 10 XLM now"), null);
  assert.equal(stellarAllowanceReply("Pay my monthly Netflix bill"), null);
  assert.equal(stellarAllowanceReply("Show my Stellar allowances")?.actions[0]?.kind, "stellar_allowance");
});

test("precise base units, constructor struct, and deterministic contract ID", () => {
  assert.equal(xlmUnits("1.0000001"), 10_000_001n);
  assert.equal(formatXlmUnits(10_000_001n), "1.0000001");
  for (const bad of ["0", "-1", "1e-7", "0.00000001", "NaN"]) assert.throws(() => xlmUnits(bad));
  assert.equal(StrKey.isValidContract(contractId), true);
  assert.notEqual(contractIdFor(terms.owner, Buffer.alloc(32, 8)), contractId);
  const encoded = scValToNative(constructorTerms(terms));
  assert.equal(encoded.asset, NATIVE_ASSET);
  assert.equal(encoded.payment_amount, 10_000_001n);
  assert.equal(encoded.owner, terms.owner);
  assert.deepEqual(validateAllowanceTerms(terms, now), terms);
  assert.throws(() => validateAllowanceTerms({ ...terms, totalBudget: "0.1" }, now));
  assert.throws(() => validateAllowanceTerms({ ...terms, firstDue: now }, now));
  assert.throws(() => validateAllowanceTerms({ ...terms, recipient: "invalid" }, now));
  const create = allowanceOperation({ action: "create", terms }, wasmHash, now, undefined, Buffer.alloc(32, 9));
  assert.equal(create.contractId, contractId);
  assert.equal(create.signer, terms.owner);
});

test("reads only verified native XLM allowance state from the expected WASM instance", () => {
  const symbol = (value: string) => xdr.ScVal.scvSymbol(value);
  const entry = (key: string, val: xdr.ScVal) => new xdr.ScMapEntry({ key: symbol(key), val });
  const map = xdr.ScVal.scvMap([
    entry("next_due", nativeToScVal(BigInt(state.nextDue), { type: "u64" })),
    entry("next_sequence", nativeToScVal(1n, { type: "u64" })),
    entry("revoked", nativeToScVal(false)),
    entry("spent", nativeToScVal(0n, { type: "i128" })),
    entry("terms", constructorTerms(terms)),
  ]);
  const instance = new xdr.ScContractInstance({
    executable: xdr.ContractExecutable.contractExecutableWasm(Buffer.from(wasmHash, "hex")),
    storage: [new xdr.ScMapEntry({ key: xdr.ScVal.scvVec([symbol("Allowance")]), val: map })],
  });
  assert.deepEqual(decodeAllowance(contractId, instance, wasmHash, 100_000_000n), state);
  assert.throws(() => decodeAllowance(contractId, instance, "11".repeat(32), 0n), /not a configured/);
});

test("only owner can fund/revoke/recover and only the agent can pay the exact next sequence", () => {
  const pay = allowanceOperation({ action: "pay", signer: terms.agent, contractId }, wasmHash, now, state);
  assert.equal(pay.signer, terms.agent);
  const tx = new TransactionBuilder(new Account(terms.agent, "0"), { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(pay.operation).setTimeout(120).build();
  const op = tx.operations[0];
  assert.equal(op.type, "invokeHostFunction");
  if (op.type !== "invokeHostFunction") throw new Error("Wrong operation");
  assert.equal(op.func.invokeContract().functionName().toString(), "pay");
  assert.equal(scValToNative(op.func.invokeContract().args()[0]), 1n);
  assert.throws(() => allowanceOperation({ action: "pay", signer: terms.owner, contractId }, wasmHash, now, state), /agent/);
  assert.throws(() => allowanceOperation({ action: "pay", signer: terms.agent, contractId }, wasmHash, now, { ...state, nextDue: now + 1 }), /not due/);
  assert.throws(() => allowanceOperation({ action: "pay", signer: terms.agent, contractId }, wasmHash, now, { ...state, balance: "0" }), /insufficient/);
  assert.throws(() => allowanceOperation({ action: "revoke", signer: terms.agent, contractId }, wasmHash, now, state), /owner/);
  assert.throws(() => allowanceOperation({ action: "withdraw", signer: terms.owner, amount: "1", contractId }, wasmHash, now, state), /Revoke/);
  assert.doesNotThrow(() => allowanceOperation({ action: "withdraw", signer: terms.owner, amount: "1", contractId }, wasmHash, now, { ...state, revoked: true }));
  assert.throws(() => allowanceOperation({ action: "fund", signer: terms.owner, amount: "1", contractId }, wasmHash, now, state), /remaining/);
});

test("signatures bind the reviewed envelope, expected signer, and network", () => {
  const build = (amount: string, networkPassphrase: string = Networks.TESTNET) => new TransactionBuilder(new Account(terms.owner, "0"), { fee: BASE_FEE, networkPassphrase, timebounds: { minTime: 0, maxTime: now + 120 } })
    .addOperation(Operation.payment({ destination: terms.recipient, asset: Asset.native(), amount })).build();
  const unsigned = build("1");
  const prepared = { hash: unsigned.hash().toString("hex"), signer: terms.owner } as StellarPreparedAllowance;
  assert.throws(() => verifySignedAllowance(prepared, unsigned.toXDR()), /does not match/);
  const signed = build("1");
  signed.sign(owner);
  assert.equal(verifySignedAllowance(prepared, signed.toXDR()).hash().toString("hex"), prepared.hash);
  const changed = build("2"); changed.sign(owner);
  assert.throws(() => verifySignedAllowance(prepared, changed.toXDR()), /does not match/);
  const wrongNetwork = build("1", Networks.PUBLIC); wrongNetwork.sign(owner);
  assert.throws(() => verifySignedAllowance(prepared, wrongNetwork.toXDR()), /does not match/);
  const wrongSigner = build("1"); wrongSigner.sign(agent);
  assert.throws(() => verifySignedAllowance(prepared, wrongSigner.toXDR()), /does not match/);
});



test("mock RPC prepares and submits once, rejects other vaults, and distinguishes confirmation from pending", async () => {
  const prev = process.env.STELLAR_ALLOWANCE_WASM_HASH;
  process.env.STELLAR_ALLOWANCE_WASM_HASH = wasmHash;
  let broadcasts = 0;
  let confirmed = false;
  try {
    const service = new StellarAllowanceService(() => ({
      getNetwork: async () => ({ passphrase: Networks.TESTNET }),
      getAccount: async () => new Account(terms.owner, "0"),
      prepareTransaction: async (tx: Transaction) => tx,
      sendTransaction: async (tx: Transaction) => { broadcasts++; return { status: "PENDING", hash: tx.hash().toString("hex") }; },
      getTransaction: async (hash: string) => confirmed
        ? { status: "SUCCESS", txHash: hash, ledger: 99 }
        : { status: "NOT_FOUND", txHash: hash, latestLedgerCloseTime: now, oldestLedgerCloseTime: now - 10 },
    } as never));
    const prepared = await service.prepare("vault-a", { action: "create", terms });
    const signed = TransactionBuilder.fromXDR(prepared.unsignedXdr, Networks.TESTNET) as Transaction;
    signed.sign(owner);
    await assert.rejects(service.submit("vault-b", prepared.id, signed.toXDR()), /another account/);
    const submitted = await service.submit("vault-a", prepared.id, signed.toXDR());
    assert.equal(submitted.status, "pending");
    assert.equal(broadcasts, 1);
    await assert.rejects(service.submit("vault-a", prepared.id, signed.toXDR()), /expired/);
    assert.equal((await service.confirmation(prepared.hash, prepared.expiresAt)).status, "pending");
    confirmed = true;
    assert.equal((await service.confirmation(prepared.hash, prepared.expiresAt)).ledger, 99);
  } finally {
    if (prev === undefined) delete process.env.STELLAR_ALLOWANCE_WASM_HASH;
    else process.env.STELLAR_ALLOWANCE_WASM_HASH = prev;
  }
});

test("persists authenticated DB receipts and idempotent ledger rows on confirmed allowance actions", async () => {
  const prev = process.env.STELLAR_ALLOWANCE_WASM_HASH;
  process.env.STELLAR_ALLOWANCE_WASM_HASH = wasmHash;
  const db = new PayFairDatabase(":memory:");
  try {
    const storage = new DatabaseStorageProvider(db);
    const nowIso = new Date().toISOString();
    await db.db
      .prepare(
        `INSERT INTO vaults (id, display_name, wallet_mode, stellar_public_key, stellar_secret_key, yield_vault_public_key, yield_vault_secret_key, main_balance_ngn, yield_balance_ngn, yield_apy, total_saved_ngn, autonomy_mode, turbo_policy_json, created_at)
         VALUES ('vault-a', 'Ada', 'DEMO_FRIENDBOT', ?, NULL, ?, NULL, 0, 0, 14.5, 0, 'ASK_FIRST', NULL, ?)`
      )
      .run(terms.owner, terms.owner, nowIso);

    const service = new StellarAllowanceService(
      () => ({
        getNetwork: async () => ({ passphrase: Networks.TESTNET }),
        getAccount: async () => new Account(terms.owner, "0"),
        prepareTransaction: async (tx: Transaction) => tx,
        sendTransaction: async (tx: Transaction) => ({ status: "PENDING", hash: tx.hash().toString("hex") }),
        getTransaction: async (hash: string) => ({ status: "SUCCESS", txHash: hash, ledger: 404 }),
      } as never),
      { db, storage },
    );

    const prepared = await service.prepare("vault-a", { action: "create", terms });
    const signed = TransactionBuilder.fromXDR(prepared.unsignedXdr, Networks.TESTNET) as Transaction;
    signed.sign(owner);
    await service.submit("vault-a", prepared.id, signed.toXDR());

    const first = await service.confirmation(prepared.hash, prepared.expiresAt, "vault-a");
    assert.equal(first.status, "confirmed");
    assert.equal(first.ledger, 404);
    assert.ok(first.receiptUrl?.startsWith("/api/media/receipts/stellar_allowance_"));
    assert.equal(first.ledgerRecorded, true);

    // Polling confirmation again must NOT duplicate ledger entries
    const second = await service.confirmation(prepared.hash, prepared.expiresAt, "vault-a");
    assert.equal(second.status, "confirmed");
    const ledgerRows = await db.db
      .prepare("SELECT * FROM ledger_transactions WHERE vault_id = 'vault-a' AND stellar_tx_hash = ?")
      .all(prepared.hash);
    assert.equal(ledgerRows.length, 1);

    const receiptRows = await db.db
      .prepare("SELECT vault_id, payload_json FROM stored_receipts WHERE vault_id = 'vault-a'")
      .all();
    assert.equal(receiptRows.length, 1);

    const records = await service.listRecords("vault-a");
    assert.equal(records.contracts.includes(prepared.contractId), true);
    assert.equal(records.events.length, 1);
    assert.equal(records.events[0].status, "confirmed");
    assert.equal(records.events[0].ledger, 404);
    assert.equal(records.events[0].receiptUrl, first.receiptUrl);
  } finally {
    await db.close();
    if (prev === undefined) delete process.env.STELLAR_ALLOWANCE_WASM_HASH;
    else process.env.STELLAR_ALLOWANCE_WASM_HASH = prev;
  }
});
