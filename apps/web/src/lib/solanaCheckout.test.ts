import assert from "node:assert/strict";
import test from "node:test";
import { ComputeBudgetProgram, Keypair, SystemProgram, Transaction, TransactionInstruction, type Connection } from "@solana/web3.js";
import { assertQuotedTransfer, createQuote, formatSol, LIGHTHOUSE_PROGRAM, makeTransfer, verifyTransfer } from "./solanaCheckout";

const sender = Keypair.generate();
const recipient = Keypair.generate().publicKey.toBase58();
const blockhash = Keypair.generate().publicKey.toBase58();
const fresh = () => new Date().toISOString();

test("an illustrative USD bill uses the CoinGecko rate to calculate exact lamports", () => {
  const quote = createQuote("30.00", recipient, 80, fresh());
  assert.equal(quote.lamports, 375_000_000);
  assert.equal(formatSol(quote.lamports), "0.375");
  assert.throws(() => createQuote("30.001", recipient, 80, fresh()), /bill amount/);
  assert.throws(() => createQuote("30", "invalid", 80, fresh()), /wallet address/);
  assert.throws(() => createQuote("30", recipient, 0, fresh()), /unavailable/);
  assert.throws(() => createQuote("30", recipient, 80, new Date(0).toISOString()), /unavailable/);
});

test("only a matching confirmed transfer produces a receipt", async () => {
  const quote = createQuote("30", recipient, 80, fresh());
  const tx = makeTransfer(quote, sender.publicKey, blockhash).add(
    ComputeBudgetProgram.setComputeUnitLimit({ units: 50_000 }),
    new TransactionInstruction({ programId: LIGHTHOUSE_PROGRAM, keys: [], data: Buffer.from([0]) }),
  );
  tx.sign(sender);
  assert.equal(tx.verifySignatures(), true);

  const rpc: Pick<Connection, "getTransaction"> = {
    getTransaction: async () => ({
      slot: 12,
      transaction: { message: tx.compileMessage(), signatures: ["test-signature"] },
      meta: { fee: 5000, err: null, preBalances: [], postBalances: [] },
      version: "legacy",
    }),
  };
  const senderAddress = sender.publicKey.toBase58();
  assert.deepEqual(await verifyTransfer(rpc, "test-signature", senderAddress, quote), {
    slot: 12, lamports: 375_000_000, fee: 5000,
  });
  await assert.rejects(verifyTransfer(rpc, "test-signature", senderAddress, { ...quote, lamports: 1 }), /does not match/);
  await assert.rejects(verifyTransfer(rpc, "test-signature", senderAddress, { ...quote, recipient: senderAddress }), /does not match/);
  assert.equal(await verifyTransfer({ getTransaction: async () => null }, "test-signature", senderAddress, quote), null);
  assert.throws(() => makeTransfer({ ...quote, expiresAt: 0 }, sender.publicKey, blockhash), /expired/);
  assert.throws(() => makeTransfer({ ...quote, recipient: senderAddress }, sender.publicKey, blockhash), /different wallet/);
});
test("wallet-added checks cannot change the payment or introduce another transfer", () => {
  const quote = createQuote("1", recipient, 80, fresh());
  const tx = makeTransfer(quote, sender.publicKey, blockhash);
  assert.doesNotThrow(() => assertQuotedTransfer(tx, sender.publicKey.toBase58(), quote));
  const [transfer] = tx.instructions;
  const modified = new Transaction({ feePayer: sender.publicKey, recentBlockhash: blockhash });
  modified.add(transfer, SystemProgram.transfer({
    fromPubkey: sender.publicKey,
    toPubkey: Keypair.generate().publicKey,
    lamports: 1,
  }));
  assert.throws(() => assertQuotedTransfer(modified, sender.publicKey.toBase58(), quote), /does not match/);

  const unexpected = new Transaction({ feePayer: sender.publicKey, recentBlockhash: blockhash });
  unexpected.add(transfer, new TransactionInstruction({
    programId: Keypair.generate().publicKey,
    keys: [],
    data: Buffer.from([0]),
  }));
  assert.throws(() => assertQuotedTransfer(unexpected, sender.publicKey.toBase58(), quote), /does not match/);
});
