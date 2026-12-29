import assert from "node:assert/strict";

// Public evidence from the recorded browser rehearsal. No wallet or SDK required.
const hash = "d174a48ea0c1178bc5fbc636abfa9b3dc72afc289c179a1e61d089df54c5b7ca";
const sender = "GDVUVUT2BRFDRRNNFY76CWIAEJC5BXLK7USVLF5CNHPZ3WCRIACCUF6C";
const crew = [
  ["GAHJNGDHZTTRYNFSJFNNVMYIJ2RYJWJ2OCD5RPJB6TE26OOC44CFCDFL", "10.0000000"],
  ["GDVXIU6UQPHXO6GIZCLPYMMKKK5L2VSQ2N4LZYOBVSBD2QI5J7J6Y7SL", "10.0000000"],
  ["GDK4KY5OWRU2HOHCZJXLEKKBJQWLA7EZIL4Q6CPHMQES3D6RN6ZUUEDE", "10.0000000"],
  ["GBLWRRFTEP3ONDBW6UO2DCSCOOAMORI4BDJBNQ32PEBNWS3YIJTRZULV", "12.0000000"],
];

async function read(path) {
  const response = await fetch("https://horizon-testnet.stellar.org/transactions/" + hash + path,
    { signal: AbortSignal.timeout(15000), redirect: "error" });
  if (!response.ok) throw new Error("Testnet Horizon returned HTTP " + response.status);
  return response.json();
}

try {
  const [tx, page] = await Promise.all([read(""), read("/operations?order=asc")]);
  assert.equal(tx.hash, hash);
  assert.equal(tx.successful, true);
  assert.equal(tx.source_account, sender);
  assert.equal(tx.ledger, 6495976);
  assert.equal(String(tx.fee_charged), "400");
  assert.equal(tx.operation_count, crew.length);
  assert.equal(page._embedded.records.length, crew.length);
  for (const [index, [address, amount]] of crew.entries()) {
    const op = page._embedded.records[index];
    assert.equal(op.transaction_hash, hash);
    assert.equal(op.transaction_successful, true);
    assert.equal(op.source_account, sender);
    assert.equal(op.type, "create_account");
    assert.equal(op.funder, sender);
    assert.equal(op.account, address);
    assert.equal(op.starting_balance, amount);
    console.log(address, amount, "XLM");
  }
  console.log("PASS | Stellar Testnet | 4 accounts | 42 XLM | fee 0.00004 XLM | ledger", tx.ledger);
} catch (error) {
  console.error("Receipt unverified.", error.message);
  process.exitCode = 1;
}
