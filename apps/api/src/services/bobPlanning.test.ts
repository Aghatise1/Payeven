import { quoteImpact } from "./bobBillCheck.js";
import assert from "node:assert/strict";
import { it } from "node:test";
import type { AgentTask, VirtualSubCard } from "@payfair/shared";
import { buildBobReplyAsync } from "./bobChat.js";
import { draftBobRequest } from "./bobDraft.js";
import { bobWalletReply } from "./bobWallet.js";
import { followup } from "./bobPlanning.js";
import { PriceTriggerService } from "./priceTriggerService.js";
import { PayFairDatabase } from "../db/database.js";
import { PayFairService } from "./payfairService.js";
import { SandboxCardIssuerProvider } from "../providers/cardIssuer.js";
import { StellarTestnetProvider } from "../providers/stellar.js";
import { AIAgentProvider } from "../providers/aiAgent.js";
import { LocalStorageProvider } from "../providers/storage.js";
import os from "node:os";

// These tests must never fall through to a configured external model.
delete process.env.OPENAI_API_KEY;
delete process.env.GEMINI_API_KEY;

async function setup() {
  const db = new PayFairDatabase(":memory:");
  const service = new PayFairService({db,cardIssuer:new SandboxCardIssuerProvider(),
    ai:new AIAgentProvider(), stellar:new StellarTestnetProvider(),storage:new LocalStorageProvider(os.tmpdir())});
  const snapshot = await service.createEmptyVault("Ada");
  return {service, snapshot, triggers:new PriceTriggerService(db)};
}

it("handles greetings and account language without an external model", async () => {
  const {snapshot} = await setup();
  for (const phrase of ["Hi Bob", "Bob how far?", "how u dey Bob", "Hey Bob, how body?"])
    assert.match((await buildBobReplyAsync(phrase,snapshot)).text, /Hi Ada/);
  assert.match((await buildBobReplyAsync("Abeg Bob, how much I get?",snapshot)).text,/₦0 available/);
});

it("forecasts four weeks, accounts for paused and manual bills, and never spends", async () => {
  const {snapshot} = await setup();
  snapshot.vault.mainBalanceNgn=30000;
  const bill = (title:string,schedule:string,status="ACTIVE") =>
    ({title,tag:"",schedule,status,totalAmountNgn:10000} as AgentTask);
  snapshot.tasks=[bill("Music","MONTHLY_1ST"),bill("Rent","WEEKLY"),bill("Food","MANUAL"),bill("Old","WEEKLY","PAUSED"),bill("Paid","ONE_TIME","COMPLETED")];
  const q="Will my balance cover my bills?";
  const answer=await buildBobReplyAsync(q,snapshot);
  assert.match(answer.text,/Shortfall: ₦20,000/);
  assert.ok(answer.text.indexOf("Rent")<answer.text.indexOf("Music"));
  assert.match(followup("What if I add ₦25,000?",[q],snapshot)!.text,/Left over: ₦5,000/);
  assert.equal(snapshot.vault.mainBalanceNgn,30000);
  assert.match((await buildBobReplyAsync("What if I add ₦25,000?",snapshot)).text,/Left over: ₦5,000/);
});

it("flags only active subscriptions over their inactivity threshold",async()=>{
  const {snapshot}=await setup();
  const card=(label:string,days:number,status:string)=>({label,status,activity:{daysInactive:days},inactivityThresholdDays:14,monthlyBudgetNgn:1000} as VirtualSubCard);
  snapshot.cards=[card("Music",14,"ACTIVE"),card("Gym",22,"FROZEN"),card("TV",2,"ACTIVE")];
  const result=await buildBobReplyAsync("Which subscriptions are idle?",snapshot);
  assert.match(result.text,/Music · 14/);
  assert.doesNotMatch(result.text,/Gym|TV/);
});

it("recovers a draft from just the current saved conversation and forgets deleted history",async()=>{
  const {service,snapshot}=await setup();
  const other=await service.createEmptyVault("Jane");
  const id=snapshot.vault.id;
  const messages=["Schedule a monthly bill for Spotify","₦4,500","on the 28th"];
  await service.saveThread(id,"one",messages.map(text=>({role:"user",text})));
  const previous=await service.recentBobPrompts(id,"one");
  assert.deepEqual(await service.recentBobPrompts(other.vault.id,"one"),[]);
  assert.deepEqual(await service.recentBobPrompts(id,"two"),[]);
  const action=followup("Make it ₦5,000",previous,snapshot)!.actions[0];
  if(action.kind!=="review_bill") assert.fail();
  assert.deepEqual(action.bill,{title:"Spotify",amountNgn:"5000",schedule:"MONTHLY_28TH"});
  assert.deepEqual(followup("₦200",["Hello",...previous],snapshot)?.actions,[]);
  assert.deepEqual(followup("₦200",["Send ₦20 to 0123456789"],snapshot)?.actions,[]);
  assert.deepEqual(followup("₦12,34",previous,snapshot)?.actions,[]);
  await service.clearChatHistory(id);
  assert.deepEqual(await service.recentBobPrompts(id,"one"),[]);
});

it("separates shared batch amounts from duplicate or ambiguous recipients",()=>{
  const q="Send ₦5,000 each monthly to 0123456789 and 1123456789";
  const result=draftBobRequest(q)!;
  assert.match(result.text,/total 10000 NGN/);
  assert.deepEqual(result.actions,[]);
  assert.equal(result.draft?.kind,"payout");
  if(result.draft?.kind==="payout") assert.deepEqual(result.draft.recipients.map(r=>r.amount),["5000","5000"]);
  assert.equal(draftBobRequest(q+" and 0123456789")!.draft,undefined);
  assert.match(draftBobRequest(q.replace("each",""))!.text,/amount needed/);
});

it("treats alerts as price checks, ignores duplicates and never creates a trade from a question",async t=>{
  t.mock.method(globalThis,"fetch",async()=>Response.json({bitcoin:{usd:47000}}));
  const {snapshot,triggers}=await setup();
  const ask=(q:string)=>buildBobReplyAsync(q,snapshot,"UTC",undefined,triggers);
  const q="Alert me when BTC goes above $50,000.50";
  assert.match((await ask(q)).text,/Saved an alert/);
  assert.match((await ask(q)).text,/already active/);
  assert.match((await ask("Show my alerts")).text,/Alert BTC.*50,000.5/);
  for(const phrase of ["Don't buy $50 of BTC when it hits $60,000","Should I buy $50 of BTC if it drops to $40,000?", "When BTC hits $50,000, buy $100 of ETH","If BTC hits $40k, buy $50","Alert me when BTC hits $40,000"]) {
    assert.equal(await bobWalletReply("test",phrase),null);
    assert.doesNotMatch((await ask(phrase)).text,/Saved /);
  }
  assert.equal((await triggers.listRules(snapshot.vault.id)).length,1);
  assert.match((await ask("When Bitcoin drops below $40,000, buy $50 of Bitcoin")).text,/Saved BUY/);
  assert.match((await ask("Sell $25 of BTC if it rises above $70,000")).text,/Saved SELL/);
  assert.match((await ask("Notify me if BTC falls below $49,000")).text,/TRIGGERED/);
  assert.equal((await triggers.listRules(snapshot.vault.id)).length,4);
});

it("quotes crypto-funded purchases and keeps cancellation separate from approval",async t=>{
  t.mock.method(globalThis,"fetch",async()=>Response.json({bitcoin:{usd:47000},"usd-coin":{usd:1}}));
  for(const q of ["Abeg Bob, use 10 USDC to buy BTC", "Hi Bob, please buy Bitcoin with 10 USDC"]) {
    const action=(await bobWalletReply("test",q))?.actions[0];
    if(action?.kind!=="review_wallet" || action.draft.kind!=="buy") assert.fail(q);
    assert.equal(action.draft.funding?.units,10);
    assert.equal(action.amountNgn,0);
  }
  for(const q of ["Don't send $10 on Base to 0x"+"a".repeat(40),"I no wan buy BTC","Cancel buying BTC"]) {
    assert.deepEqual((await bobWalletReply("test",q))?.actions,[]);
  }
});

it("answers from recorded simulations and never repeats a debit",async()=>{
  const {service,snapshot}=await setup();
  const id=snapshot.vault.id;
  await service.fundMainVault(id,20000);
  const draft={kind:"buy" as const, symbol:"BTC",coin:"Bitcoin",network:"Bitcoin",contract:"",amountUsd:10,units:0.0002};
  for(let n=0;n<2;n++) assert.ok(await service.recordBobWalletSimulation(id,"purchase1",draft,15500));
  const current=await service.getDashboardSnapshot(id);
  assert.equal(current.vault.mainBalanceNgn,4500);
  assert.match((await buildBobReplyAsync("How much BTC do I have?",current)).text,/0.0002 BTC/);
  const answer=await buildBobReplyAsync("Did I buy Bitcoin?",current);
  assert.match(answer.text,/Bought .* BTC with ₦15,500/);
  assert.equal(answer.text.split("Bought").length,2);
  assert.match((await buildBobReplyAsync("Did I buy ETH?",current)).text,/no matching/);
  assert.deepEqual(answer.actions,[]);
  assert.equal((await service.getDashboardSnapshot(id)).vault.mainBalanceNgn,4500);
});

it("checks a purchase and requested buffer against scheduled bills without changing the account", async () => {
  const {service, snapshot} = await setup();
  const id = snapshot.vault.id;
  await service.fundMainVault(id, 50000);
  for (const [title, amountNgn, schedule] of [
    ["Rent", 30000, "MONTHLY_1ST"], ["Spotify", 1000, "WEEKLY"], ["Manual", 9000, "MANUAL"],
  ] as const) {
    await service.createTask(id, {title, tag:"Bills", taskType:"RECURRING_BILL", schedule,
      recipients:[{name:"Test",identifier:"0123456789", amountNgn}]});
  }
  const before = await service.getDashboardSnapshot(id);
  const ask = async (q:string) => (await buildBobReplyAsync(q, before)).text;
  assert.match(await ask("How much can I spend after bills?"), /₦16,000/);
  assert.match(await ask("Can I spend ₦15,500 and keep ₦5,000 aside?"), /₦4,500 short.*\n.*\n.*₦11,000/);
  assert.match(await ask("Can I spend ₦16,000 and still cover my bills?"), /₦0 left/);
  assert.match(await ask("What if I spend ₦16,000.01?"), /₦0.01 short/);
  assert.match(await ask("What if I skip Spotify?"), /₦4,000.*\n.*₦20,000/);
  assert.match(await ask("What if I skip Gym?"), /couldn’t match/);
  const plan = await service.billPlan(id);
  assert.equal(plan.tasks.length, 2);
  assert.ok(plan.tasks.every(t => !("recipients" in t)));
  assert.match(quoteImpact(plan, 20000), /₦4,000 short.*₦16,000/);
  assert.match(quoteImpact(plan, 51000), /₦1,000 more/);
  assert.match(quoteImpact({...plan,balance:30000}, 500), /already ₦4,000 short/);
  const after = await service.getDashboardSnapshot(id);
  assert.deepEqual(after.tasks,before.tasks);
  assert.deepEqual(after.transactions,before.transactions);
  assert.equal(after.vault.mainBalanceNgn,50000);
});

it("does not guess ambiguous bills, mixed currencies or malformed amounts",async()=>{
  const {snapshot}=await setup();
  snapshot.tasks=["Rent home","Rent office"].map(title=>({title,tag:"Bills",status:"ACTIVE",schedule:"ONE_TIME",totalAmountNgn:10} as AgentTask));
  assert.match((await buildBobReplyAsync("What if I pause rent?",snapshot)).text,/More than one/);
  for (const q of ["Can I spend ₦1,00?", "Can I spend $10?", "What if I spend ₦30 or ₦40?"]) {
    const reply=await buildBobReplyAsync(q,snapshot);
    assert.match(reply.text,/Try/);
    assert.deepEqual(reply.actions,[]);
  }
});
