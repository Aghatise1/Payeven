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
  const r=await wallet.exchange("v","s",rev,"one",input,unlocked);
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
