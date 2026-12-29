import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { Keypair } from "@stellar/stellar-sdk";
import { PayFairDatabase } from "../db/database.js";
import { BobTestWallet } from "./bobTestWallet.js";
import { BobProjectJobs,parseProjectOrder } from "./bobProjectJobs.js";

const a=Keypair.random().publicKey(), b=Keypair.random().publicKey();
const later="Create project Wedding. Pay in 30 minutes: Video 10 XLM "+a+", DJ 12 XLM "+b;
const instant=later.replace("in 30 minutes","now");

test("project payouts require explicit timing and unique named recipients",()=>{
  assert.equal(parseProjectOrder(later).total,"22.0000000");
  assert.equal(parseProjectOrder(instant).minutes,0);
  assert.equal(parseProjectOrder(instant.replace("project Wedding","a Wedding project")).name,"Wedding");
  assert.equal(parseProjectOrder(later.replaceAll("XLM","USDC")).asset,"USDC");
  for(const bad of [later.replace("30","0"),later.replace("30","1441"),later.replace(b,a),later.replace("Video","DJ"),
    "don't "+instant,instant+" tomorrow",instant.replace("Pay now","Pay"),instant.replace("XLM","USDC"),instant.replace("Video","skip Video"),instant.slice(0,-2)])
    assert.throws(()=>parseProjectOrder(bad));
});

async function setup(chain?:ConstructorParameters<typeof BobTestWallet>[1]){
  const database=new PayFairDatabase(":memory:");
  const db=database.db;
  let clock=Date.now();
  const key=randomBytes(32);
  const wallet=new BobTestWallet(db,chain,()=>key);
  await db.prepare("INSERT INTO vaults(id,display_name,wallet_mode,stellar_public_key,yield_vault_public_key,main_balance_ngn,yield_balance_ngn,created_at) VALUES ('v','Demo','FREIGHTER','original','',0,0,'now')").run();
  await db.prepare("INSERT INTO users(id,name,email,password_hash,password_salt,vault_id,created_at) VALUES ('u','Demo','qa@example.test','unused','unused','v','now')").run();
  await db.prepare("INSERT INTO sessions(token,user_id,created_at,expires_at) VALUES ('hash','u','now',?)").run(new Date(clock+86400000).toISOString());
  await wallet.create("v");
  const revision=async()=>String((await db.prepare("SELECT revision FROM bob_test_wallets").get())!.revision);
  await wallet.mode("v","turbo",await revision());
  const rev=await revision();
  const fresh=()=>new BobProjectJobs(database,wallet,()=>clock);
  const jobs=fresh();
  return {wallet,db,database,jobs,fresh,advance:(ms:number)=>clock+=ms,
    place:(cmd:string,request=randomUUID())=>jobs.create("v","hash","turbo",rev,request,cmd)};
}

test("timer survives a new worker, two competing ticks execute once and retries do not repay",async t=>{
  const f=await setup();t.after(()=>f.database.close());
  const send=t.mock.method(f.wallet,"send",async()=>({status:"confirmed"}));
  const id=randomUUID();
  const job=await f.place(later,id);
  assert.equal(job.state,"scheduled");
  await assert.rejects(f.place(later));
  await assert.rejects(f.place(instant,id));
  await assert.rejects(f.jobs.cancel("another",job.id));
  assert.deepEqual(await f.jobs.list("another"),[]);
  f.advance(1799999);await f.fresh().tick();
  assert.equal(send.mock.callCount(),0);
  f.advance(1);await Promise.all([f.jobs.tick(),f.fresh().tick()]);
  await f.jobs.tick();
  assert.equal((await f.place(later,id)).state,"confirmed");
  assert.equal(send.mock.callCount(),1);
});

test("cancel, replace and revoke Turbo before a payout",async t=>{
  const f=await setup();t.after(()=>f.database.close());
  const send=t.mock.method(f.wallet,"send",async()=>{throw Error("unexpected")});
  const j=await f.place(later);
  await f.jobs.cancel("v",j.id);
  const updated=await f.place(later.replace("12 XLM","15 XLM"));
  assert.equal(updated.total,"25.0000000");
  await f.wallet.mode("v",null,"");
  f.advance(1800000);await f.jobs.tick();
  assert.ok((await f.jobs.list("v")).every(row=>row.state==="cancelled"));
  assert.equal(send.mock.callCount(),0);
  await assert.rejects(f.place(instant));
});

test("logout and missed deadlines block unattended payments",async t=>{
  const f=await setup();t.after(()=>f.database.close());
  const send=t.mock.method(f.wallet,"send",async()=>{throw Error("unexpected")});
  await f.place(later);f.advance(2100001);await f.jobs.tick();
  assert.equal((await f.jobs.list("v"))[0].state,"expired");
  await f.place(later);await f.db.prepare("DELETE FROM sessions").run();
  f.advance(1800000);await f.jobs.tick();
  assert.equal((await f.jobs.list("v"))[0].state,"cancelled");
  assert.equal(send.mock.callCount(),0);
});

test("an interrupted broadcast reconciles the original hash without resending",async t=>{
  let broadcasts=0,source="",settled=false;
  const f=await setup({
    async getTestnetAccountSnapshot(publicKey){
      return {publicKey,totalStroops:10000000000n,subentryCount:0,numSponsoring:0,numSponsored:0,sellingLiabilitiesStroops:0n,baseReserveStroops:5000000n,baseFeeStroops:100n,maxFeeStroops:100n,sequence:"24"};
    },
    async submitSignedTransactionXdr(){broadcasts++;throw Error("Timeout after submit");},
    async getConfirmedTransactionOperations(hash){
      if(!settled)throw Error("Offline");
      return {hash,sourceAccount:source,successful:true,ledger:1,feeChargedStroops:200n,memo:null,createdAt:"now",
        operations:[a,b].map((to,i)=>({id:String(i),type:"payment" as const,from:source,to,assetType:"native",amountStroops:i?120000000n:100000000n}))};
    }
  });
  t.after(()=>f.database.close());
  source=String((await f.db.prepare("SELECT address FROM bob_test_wallets").get())!.address);
  const id=randomUUID();
  const first=await f.place(instant,id);
  assert.equal(first.state,"pending");
  await f.fresh().tick();
  await assert.rejects(f.place(instant));
  settled=true;
  await f.fresh().tick();
  const receipt=await f.place(instant,id);
  assert.equal(receipt.state,"confirmed");
  assert.equal(receipt.hash,first.hash);
  assert.equal(broadcasts,1);
});

test("project punctuation preserves destinations and cannot replace a paid list",async t=>{
  const f=await setup(); t.after(()=>f.database.close());
  const send=t.mock.method(f.wallet,"send",async()=>({status:"confirmed"}));
  const command=instant.replace("project ","project: ").replace("Video ","Video: ").replace(", DJ","\n\nDJ");
  assert.deepEqual(parseProjectOrder(command),parseProjectOrder(instant));
  assert.throws(()=>parseProjectOrder(command.replace("Pay now","Do not pay now")));
  await f.place(command);
  await assert.rejects(f.place(instant.replace(a,Keypair.random().publicKey()).replace(b,Keypair.random().publicKey())),/None of the addresses/);
  await assert.rejects(f.place(instant.replace(a,Keypair.random().publicKey())),/Some of the addresses/);
  await assert.rejects(f.place(instant),/confirmed payout/);
  assert.equal(send.mock.callCount(),1);
});

test("compact project commands keep each amount attached to its address",()=>{
  const expected=parseProjectOrder(instant);
  for(const join of [" ", "\t", "\n", "\n\n", ",", "; ", " and ", "\n- ", "\n2. "]) {
    assert.deepEqual(parseProjectOrder(instant.replace(", ",join)),expected);
  }
  assert.deepEqual(parseProjectOrder("Please create a project called Wedding and pay now: 10 XLM to Video "+a+" 12 XLM DJ "+b),expected);
  for(const bad of ["- 10 XLM Video "+a,"10 XLM 12 XLM Video "+a,"Video 10 XLM","Video -10 XLM "+a,"Video 10 XLM "+a+" unless"])
    assert.throws(()=>parseProjectOrder("Create project Wedding. Pay now: "+bad+" DJ 12 XLM "+b));
});
