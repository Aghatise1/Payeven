import test from "node:test";
import assert from "node:assert/strict";
import { Keypair, Transaction, TransactionBuilder, Networks } from "@stellar/stellar-sdk";
import { randomBytes } from "node:crypto";
import { PayFairDatabase } from "../db/database.js";
import { BobTestWallet, parseTurbo } from "./bobTestWallet.js";

test("only a complete, explicit single XLM command qualifies",()=>{
  const dest=Keypair.random().publicKey();
  const text="send 1.0000001 XLM to this address "+dest;
  assert.equal(parseTurbo(text).value,10000001n);
  for(const bad of [text+" tomorrow","don't "+text,text+" and "+dest,"send 5 XLM to Alex",text.slice(0,-1),"send 0 xlm to "+dest,"send 0.00000001 XLM to "+dest])
    assert.throws(()=>parseTurbo(bad));
});

test("isolated Testnet wallet, scoped authorisation, duplicate block and ledger verification",async t=>{
  const db=new PayFairDatabase(":memory:");
  t.after(()=>db.close());
  await db.db.prepare("INSERT INTO vaults(id,display_name,wallet_mode,stellar_public_key,yield_vault_public_key,main_balance_ngn,yield_balance_ngn,created_at) VALUES ('v','Demo','FREIGHTER','original','',0,0,'now')").run();
  const dest=Keypair.random().publicKey();
  const key=randomBytes(32);
  const sign=t.mock.method(Transaction.prototype,"sign",()=>{});
  let recordedXdr="";
  let source="", broadcasts=0, verified=false;
  const wallet=new BobTestWallet(db.db,{
    async getTestnetAccountSnapshot(publicKey) {
      return {publicKey,totalStroops:10000000000n,subentryCount:0,numSponsoring:0,numSponsored:0,sellingLiabilitiesStroops:0n,baseReserveStroops:5000000n,baseFeeStroops:100n,maxFeeStroops:663780n,sequence:"24"};
    },
    async submitSignedTransactionXdr(xdr){
      broadcasts++;
      const tx=TransactionBuilder.fromXDR(xdr,Networks.TESTNET);
      recordedXdr=xdr;
      return {hash:tx.hash().toString("hex"),timedOut:false};
    },
    async getConfirmedTransactionOperations(hash) {
      return {hash,sourceAccount:source,successful:true,ledger:1,feeChargedStroops:100n,memo:null,createdAt:"now",
        operations:[{id:"op",type:"payment",from:source,to:verified?dest:"wrong",assetType:"native",amountStroops:100000000n}]};
    }
  },()=>key);
  await wallet.create("v");
  await new BobTestWallet(db.db, undefined, () => key).verifyStoredKeys();
  await assert.rejects(new BobTestWallet(db.db, undefined, () => randomBytes(32)).verifyStoredKeys(), /does not match/);
  await wallet.create("v");
  const info=await wallet.info("v","s");
  source=info.address!;
  assert.equal(info.turbo,false);
  assert.equal((await db.db.prepare("SELECT stellar_public_key FROM vaults").get())?.stellar_public_key,"original");
  assert.match(String((await db.db.prepare("SELECT encrypted_seed FROM bob_test_wallets").get())?.encrypted_seed),/^enc:v1:/);
  const command= "send 10 xlm to this address "+dest;
  const preview=await wallet.preview("v","s",info.revision!,command);
  assert.equal(preview.destination,dest);
  assert.equal(preview.maxFee,"0.0010000");
  await assert.rejects(wallet.send("v","s",info.revision!,"auto",command,async()=>true),/changed/);
  await assert.rejects(wallet.send("v","s",info.revision!,"manual",command,async()=>true,"0.0000100"),/increased/);
  await wallet.mode("v","s",info.revision!);
  await assert.rejects(wallet.send("v","s",info.revision!,"manual",command,async()=>true,preview.maxFee),/changed/);
  const current=await wallet.info("v","s");
  const send=(value:string,session="s",unlock=async()=>true)=>wallet.send("v",session,current.revision!,"once", "send "+value+" xlm to this address "+dest,unlock);
  await assert.rejects(send("999"),/spendable/);
  await assert.rejects(send("10","different"),/changed/);
  await assert.rejects(send("10","s",async()=>false),/Unlock/);
  assert.equal(sign.mock.callCount(),0);
  const both=await Promise.allSettled([send("10"),send("10")]);
  assert.equal(both.filter(x=>x.status==="fulfilled").length,1,JSON.stringify(both));
  assert.equal((await wallet.info("v","s")).history[0].status,"pending");
  verified=true;
  assert.equal((await wallet.info("v","s")).history[0].status,"confirmed");
  await assert.rejects(send("10"),/pending/);
  await assert.rejects(send("2","s",async()=>{await wallet.mode("v",null,"");return true;}),/stopped/);
  assert.equal(sign.mock.callCount(),1);
  assert.equal(broadcasts,1);
  const tx=TransactionBuilder.fromXDR(recordedXdr,Networks.TESTNET);
  assert.equal(tx.fee,"10000");
  assert.equal(tx.signatures.length,0);
});

test("Turbo swaps are session bound, use the server wallet and reconcile only the exact transaction",async t=>{
  const db=new PayFairDatabase(":memory:");
  t.after(()=>db.close());
  await db.db.prepare("INSERT INTO vaults(id,display_name,wallet_mode,stellar_public_key,yield_vault_public_key,main_balance_ngn,yield_balance_ngn,created_at) VALUES ('v','Demo','FREIGHTER','original','',0,0,'now')").run();
  const key=randomBytes(32);
  const sign=t.mock.method(Transaction.prototype,"sign",()=>{});
  const {issuer}=await import("@payfair/shared/testnetSwap");
  let source="",recorded="",trusted=false,sequence="24",confirmed=false;
  const line={asset_code:"USDC",asset_issuer:issuer,is_authorized:true,limit:"1000",balance:"10",selling_liabilities:"0",buying_liabilities:"0"};
  const row={source_asset_type:"native",source_amount:"10",destination_asset_type:"credit_alphanum4",destination_asset_code:"USDC",destination_asset_issuer:issuer,destination_amount:"15",path:[]};
  t.mock.method(globalThis,"fetch",async(url:string)=>Response.json(url.includes("/accounts/")?{id:source,sequence,balances:[line]}:{_embedded:{records:[row]}}));
  const wallet=new BobTestWallet(db.db,{
    async getTestnetAccountSnapshot(publicKey){
      return {publicKey,sequence,totalStroops:1000000000n,subentryCount:1,numSponsoring:0,numSponsored:0,sellingLiabilitiesStroops:0n,baseReserveStroops:5000000n,baseFeeStroops:100n,maxFeeStroops:1000n,assets:trusted?[{code:"USDC",issuer,balance:"10"}]:[]};
    },
    async submitSignedTransactionXdr(xdr){
      recorded=xdr;
      return {hash:TransactionBuilder.fromXDR(xdr,Networks.TESTNET).hash().toString("hex"),timedOut:false};
    },
    async getConfirmedTransactionOperations(hash){
      return {hash:confirmed?hash:"unrelated",sourceAccount:source,successful:true,ledger:3,feeChargedStroops:100n,memo:null,createdAt:"now",operations:[]};
    }
  },()=>key);
  await wallet.create("v");
  const initial=await wallet.info("v","s");
  source=initial.address!;
  const input={amount:"10",from:"XLM"} as const;
  const unlocked=async()=>true;
  await assert.rejects(wallet.exchange("v","s",initial.revision!,"one",input,unlocked),/Mode changed/);
  await wallet.mode("v","s",initial.revision!);
  const rev=(await wallet.info("v","s")).revision!;
  await assert.rejects(wallet.exchange("v","other",rev,"one",input,unlocked),/Mode changed/);
  await assert.rejects(wallet.exchange("v","s",rev,"one",input,unlocked),/Enable Testnet USDC/);
  assert.equal(sign.mock.callCount(),0);
  confirmed=true;
  await wallet.exchange("v","s",rev,"setup",null,unlocked);
  const trust=TransactionBuilder.fromXDR(recorded,Networks.TESTNET);
  assert.equal(trust.operations[0].type,"changeTrust");
  trusted=true;sequence="25";confirmed=false;
  await assert.rejects(wallet.exchange("v","s",rev,"one",input,unlocked,"16"),/Rate changed/);
  await assert.rejects(wallet.exchange("v","s",rev,"one",input,unlocked,"14",true),/Mode changed/);
  const r=await wallet.exchange("v","s",rev,"one",input,unlocked,"14.925");
  assert.equal(r.status,"pending");
  const tx=TransactionBuilder.fromXDR(recorded,Networks.TESTNET);
  assert.equal(tx.signatures.length,0);
  const op=tx.operations[0];
  assert.ok(op.type==="pathPaymentStrictSend");
  assert.equal(op.destination,source);
  assert.equal(op.destAsset.getIssuer(),issuer);
  assert.equal(op.destMin,"14.9250000");
  await assert.rejects(wallet.exchange("v","s",rev,"two",input,unlocked),/pending/);
  assert.equal(sign.mock.callCount(),2);
  confirmed=true;
  assert.equal((await wallet.info("v","s")).history.find(a=>a.tx_hash===r.tx_hash)?.status,"confirmed");
});

for (const size of [3,4]) test(size+" selected from four: multi-address atomic batch sends 10 XLM per selected wallet and reconciles every operation", async t => {
  const db = new PayFairDatabase(":memory:");
  t.after(() => db.close());
  await db.db.prepare("INSERT INTO vaults(id,display_name,wallet_mode,stellar_public_key,yield_vault_public_key,main_balance_ngn,yield_balance_ngn,created_at) VALUES ('v','Demo','FREIGHTER','original','',0,0,'now')").run();
  const [d1, d2, d3, d4] = [Keypair.random().publicKey(), Keypair.random().publicKey(), Keypair.random().publicKey(), Keypair.random().publicKey()];
  const fundedSet = new Set([d3, d4]);
  const key = randomBytes(32);
  t.mock.method(Transaction.prototype, "sign", () => {});
  let source = "";
  let recordedXdr = "";
  const wallet = new BobTestWallet(db.db, {
    async getTestnetAccountSnapshot(publicKey) {
      if (publicKey === source || fundedSet.has(publicKey)) {
        return { publicKey, totalStroops: 10000000000n, subentryCount: 0, numSponsoring: 0, numSponsored: 0, sellingLiabilitiesStroops: 0n, baseReserveStroops: 5000000n, baseFeeStroops: 100n, maxFeeStroops: 1000n, sequence: "40" };
      }
      return null; // d1 and d2 are unfunded -> createAccount
    },
    async submitSignedTransactionXdr(xdr) {
      recordedXdr = xdr;
      return { hash: TransactionBuilder.fromXDR(xdr, Networks.TESTNET).hash().toString("hex"), timedOut: false };
    },
    async getConfirmedTransactionOperations(hash) {
      return {
        hash,
        sourceAccount: source,
        successful: true,
        ledger: 12,
        feeChargedStroops: 400n,
        memo: null,
        createdAt: "now",
        operations: [
          { id: "op1", type: "create_account", from: source, to: d1, assetType: "native", amountStroops: 100000000n },
          { id: "op2", type: "create_account", from: source, to: d2, assetType: "native", amountStroops: 100000000n },
          { id: "op3", type: "payment", from: source, to: d3, assetType: "native", amountStroops: 100000000n },
          { id: "op4", type: "payment", from: source, to: d4, assetType: "native", amountStroops: 100000000n },
        ].slice(0,size),
      };
    },
  }, () => key);

  await wallet.create("v");
  const initial = await wallet.info("v", "s");
  source = initial.address!;
  const cmd = `Send 10 XLM each to the first ${size} addresses:\n${d1}\n${d2}\n${d3}\n${d4}`;
  await assert.rejects(wallet.preview("v","s",initial.revision!,cmd.replace(d1,source)), /other than/);
  await assert.rejects(wallet.preview("v","s",initial.revision!,cmd.replace("10 XLM","900 XLM")), /spendable/);
  const preview = await wallet.preview("v", "s", initial.revision!, cmd);
  assert.equal(recordedXdr,"");
  assert.equal((await wallet.info("v","s")).history.length,0);
  assert.equal(preview.destinations.length, size);
  assert.equal(preview.perRecipientAmount, "10.0000000");
  assert.equal(preview.totalAmount, size+"0.0000000");
  assert.equal(preview.maxFee, "0.000"+size+"000");

  await wallet.mode("v", "s", initial.revision!);
  const turboInfo = await wallet.info("v", "s");
  const res = await wallet.send("v", "s", turboInfo.revision!, "batch-4", cmd, async () => true);
  assert.equal(res.status, "confirmed");
  assert.equal(res.amount, size+"0.0000000");

  const tx = TransactionBuilder.fromXDR(recordedXdr, Networks.TESTNET);
  assert.equal(tx.operations.length, size);
  assert.deepEqual(tx.operations.map(op=>"destination" in op ? op.destination : null),[d1,d2,d3,d4].slice(0,size));
  assert.equal(tx.signatures.length,0);
  assert.equal((await wallet.info("v","s")).history.length,1);
  assert.equal(tx.operations[0].type, "createAccount");
  assert.equal(tx.operations[1].type, "createAccount");
  assert.equal(tx.operations[2].type, "payment");
  if(size===4) assert.equal(tx.operations[3].type, "payment");
});

test("unequal multi-address XLM batch and Testnet USDC batch enforce trustlines, balances, and per-op reconciliation", async t => {
  const db = new PayFairDatabase(":memory:");
  t.after(() => db.close());
  await db.db.prepare("INSERT INTO vaults(id,display_name,wallet_mode,stellar_public_key,yield_vault_public_key,main_balance_ngn,yield_balance_ngn,created_at) VALUES ('v','Demo','FREIGHTER','original','',0,0,'now')").run();
  const { issuer } = await import("@payfair/shared/testnetSwap");
  const [a1, a2, a3] = [Keypair.random().publicKey(), Keypair.random().publicKey(), Keypair.random().publicKey()];
  const key = randomBytes(32);
  t.mock.method(Transaction.prototype, "sign", () => {});
  let source = "";
  let recordedXdr = "";
  let mode: "xlm" | "usdc" = "xlm";

  const wallet = new BobTestWallet(db.db, {
    async getTestnetAccountSnapshot(publicKey) {
      const hasUsdc = publicKey === source || publicKey === a1 || publicKey === a2;
      return {
        publicKey,
        totalStroops: 10000000000n,
        subentryCount: 1,
        numSponsoring: 0,
        numSponsored: 0,
        sellingLiabilitiesStroops: 0n,
        baseReserveStroops: 5000000n,
        baseFeeStroops: 100n,
        maxFeeStroops: 1000n,
        sequence: "50",
        assets: hasUsdc ? [{ code: "USDC", issuer, balance: "50.0000000" }] : [],
      };
    },
    async submitSignedTransactionXdr(xdr) {
      recordedXdr = xdr;
      return { hash: TransactionBuilder.fromXDR(xdr, Networks.TESTNET).hash().toString("hex"), timedOut: false };
    },
    async getConfirmedTransactionOperations(hash) {
      if (mode === "xlm") {
        return {
          hash,
          sourceAccount: source,
          successful: true,
          ledger: 20,
          feeChargedStroops: 300n,
          memo: null,
          createdAt: "now",
          operations: [
            { id: "u1", type: "payment", from: source, to: a1, assetType: "native", amountStroops: 50000000n },
            { id: "u2", type: "payment", from: source, to: a2, assetType: "native", amountStroops: 120000000n },
            { id: "u3", type: "payment", from: source, to: a3, assetType: "native", amountStroops: 200000000n },
          ],
        };
      }
      return {
        hash,
        sourceAccount: source,
        successful: true,
        ledger: 21,
        feeChargedStroops: 200n,
        memo: null,
        createdAt: "now",
        operations: [
          { id: "c1", type: "payment", from: source, to: a1, assetType: "credit_alphanum4", assetCode: "USDC", assetIssuer: issuer, amountStroops: 100000000n },
          { id: "c2", type: "payment", from: source, to: a2, assetType: "credit_alphanum4", assetCode: "USDC", assetIssuer: issuer, amountStroops: 150000000n },
        ],
      };
    },
  }, () => key);

  await wallet.create("v");
  const init = await wallet.info("v", "s");
  source = init.address!;

  // Mixed assets must be rejected
  assert.throws(() => parseTurbo(`Send 5 XLM to ${a1} and 10 USDC to ${a2}`), /one asset per batch/i);

  // Unequal XLM batch: 5 + 12 + 20 = 37 XLM
  const unequalCmd = `Send 5 XLM to ${a1}, 12 XLM to ${a2}, and 20 XLM to ${a3}`;
  const preview = await wallet.preview("v", "s", init.revision!, unequalCmd);
  assert.equal(preview.asset, "XLM");
  assert.equal(preview.totalAmount, "37.0000000");
  assert.equal(preview.recipients.length, 3);

  await wallet.mode("v", "s", init.revision!);
  const turbo = await wallet.info("v", "s");
  const xlmRes = await wallet.send("v", "s", turbo.revision!, "unequal-xlm", unequalCmd, async () => true);
  assert.equal(xlmRes.status, "confirmed");
  assert.equal(xlmRes.amount, "37.0000000");

  // USDC batch to recipient without trustline (a3) must be blocked cleanly
  mode = "usdc";
  await assert.rejects(
    wallet.send("v", "s", turbo.revision!, "usdc-no-trust", `Send 10 USDC to ${a3}`, async () => true),
    /USDC trustline/i
  );

  // Unequal USDC batch to a1 (10) and a2 (15) = 25 USDC
  const usdcCmd = `Pay 10 USDC to ${a1} and 15 USDC to ${a2}`;
  const usdcRes = await wallet.send("v", "s", turbo.revision!, "unequal-usdc", usdcCmd, async () => true);
  assert.equal(usdcRes.status, "confirmed");
  assert.equal(usdcRes.amount, "25.0000000");
  const tx = TransactionBuilder.fromXDR(recordedXdr, Networks.TESTNET);
  assert.equal(tx.operations.length, 2);
});

test("Turbo preserves decimals and refuses ambiguous or malformed batches", () => {
  const [a,b] = [Keypair.random().publicKey(),Keypair.random().publicKey()];
  const cmd = 'Send 1.5 XLM to '+a+', 0.25 XLM to '+b;
  assert.equal(parseTurbo(cmd).totalValue,17500000n);
  for (const text of [cmd.replace("0.25","-5"),cmd+" and",cmd+",", "Never "+cmd,
    "Send 10 XLM each to "+a+" and "+a, "Send 10 XLM each to "+a+" and",
    "Send 10 XLM each to the first 3 addresses: "+a+" "+b,
    "Send 10 XLM each to "+a+" 12 "+b, "Send 10 XLM each to "+a+" "+b+" except "+a,
    "Send 10 XLM each to "+Array.from({length:21},()=>Keypair.random().publicKey()).join(" ")])
    assert.throws(()=>parseTurbo(text));
});

test("hosted Testnet requires explicit opt-in, PostgreSQL, a dedicated key and the Testnet endpoint", async t => {
  const { configuredTestWallet } = await import("./bobTestWallet.js");
  const { DatabaseQueries } = await import("../db/queries.js");
  const sqlite = new PayFairDatabase(":memory:");
  t.after(() => sqlite.close());
  const pg = new DatabaseQueries(async () => { throw new Error("Unexpected query"); }, fn => fn(), "postgres");
  const config = { NODE_ENV: "production", PAYEVEN_HOSTED_TESTNET_WALLET: "true",
    PAYEVEN_TESTNET_WALLET_KEY: randomBytes(32).toString("hex") };
  assert.ok(configuredTestWallet(pg, config));
  assert.ok(configuredTestWallet(sqlite.db, { NODE_ENV: "development" }));
  assert.equal(configuredTestWallet(sqlite.db, config), null);
  for (const override of [
    { PAYEVEN_HOSTED_TESTNET_WALLET: undefined },
    { PAYEVEN_HOSTED_TESTNET_WALLET: "false" },
    { PAYEVEN_TESTNET_WALLET_KEY: undefined },
    { PAYEVEN_TESTNET_WALLET_KEY: "00".repeat(32) },
    { PAYEVEN_TESTNET_WALLET_KEY: "zz".repeat(32) },
    { PAYEVEN_TESTNET_WALLET_KEY: "short" },
    { PAYEVEN_WALLET_ENCRYPTION_KEY: config.PAYEVEN_TESTNET_WALLET_KEY },
    { STELLAR_HORIZON_URL: "https://horizon.stellar.org" },
  ]) assert.equal(configuredTestWallet(pg, { ...config, ...override }), null);
});
