import { personalReply } from "./bobInsights.js";
import { allocate, subscriptionDNA } from "./bobMoneyTools.js";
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
  return {db,service, snapshot, triggers:new PriceTriggerService(db)};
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

async function moneyFixture() {
  const fixture = await setup();
  const {service, snapshot} = fixture;
  const id = snapshot.vault.id;
  for (const [title, amountNgn, schedule] of [
    ["Rent", 30000, "MONTHLY_1ST"], ["Spotify", 5000, "MONTHLY_28TH"],
    ["Food", 1000, "WEEKLY"], ["Manual", 10000, "MANUAL"],
  ] as const) {
    await service.createTask(id, {title, tag:"Bills", taskType:"RECURRING_BILL", schedule,
      recipients:[{name:"Demo",identifier:"0123456789",amountNgn}]});
  }
  const ask = async (q:string) => (await service.bobMoneyTools(id,q))!.text;
  return {...fixture,id,ask};
}

it("Subscription DNA distinguishes possible overlap, idle usage and trials without counting frozen or unmonitored cards",()=>{
  const card=(name:string,label:string,connected=true)=>({
    label, linkedService:name,last4:"7890",allowedMerchants:["Netflix"],status:"ACTIVE",
    inactivityThresholdDays:14,activity:{connected,daysInactive:16},
  } as VirtualSubCard);
  const answer=subscriptionDNA([
    card("Spotify","Music"),card(" spotify ","Other",false),
    {...card("Apple Music","Trial"),isFreeTrial:true,trialDaysRemaining:2},
    {...card("Netflix","Old"),status:"FROZEN"},
  ]);
  assert.match(answer.text,/Music overlap: Spotify and Apple Music/);
  assert.match(answer.text,/Check Spotify/);
  assert.match(answer.text,/Music · inactive/);
  assert.match(answer.text,/trial ends in 2/);
  assert.doesNotMatch(answer.text,/Other · inactive|Old|Netflix/);
  assert.match(subscriptionDNA([]).text,/No active/);
});

it("Autopilot requires an explicit order, isolates accounts and replans each top-up without moving money",async()=>{
  const {service,db,id,ask}=await moneyFixture();
  assert.match(await ask("Autopilot: Rent > Food; keep ₦5,000"),/preview/);
  assert.match(await ask("Show autopilot"),/is off/);
  for (const q of ["Don't enable Autopilot: Rent","Enable Autopilot: Rent > rent","Enable Autopilot: Unknown",
    "Enable Autopilot: Rent; keep ₦-100","Enable Autopilot: Manual","Enable Autopilot: Rent; keep ₦1,2"]) {
    await ask(q);
    assert.match(await ask("Show autopilot"),/is off/);
  }
  assert.match(await ask("Enable Autopilot: Food > Rent; keep ₦5,000"),/enabled/);
  const other=await service.createEmptyVault("Other");
  assert.match((await service.bobMoneyTools(other.vault.id,"Show autopilot"))!.text,/is off/);
  const first=await service.fundMainVault(id,20000);
  const split=first.transactions.find(t=>t.kind==="VAULT_FUND")?.metadata?.autopilotKobo;
  assert.ok(split);
  assert.equal(first.vault.mainBalanceNgn,20000);
  assert.match(await ask("Show Autopilot"),/Food · ₦4,000\n• Rent · ₦11,000 of ₦30,000/);
  const second=await service.fundMainVault(id,25000);
  assert.equal(second.transactions.filter(t=>t.metadata?.autopilotKobo).length,2);
  assert.equal(second.vault.mainBalanceNgn,45000);
  assert.match((await buildBobReplyAsync("How much can I spend?",second)).text,/up to ₦1,000/);
  assert.match((await buildBobReplyAsync("What if I skip Spotify?",second)).text,/₦6,000 left/);
  assert.match(quoteImpact(await service.billPlan(id),2000),/Autopilot buffer: ₦1,000 short/);
  assert.match(await ask("Show autopilot"),/Unassigned: ₦1,000/);
  assert.equal(second.transactions.some(t=>t.kind==="TASK_BATCH_PAYOUT"),false);
  await db.db.prepare("UPDATE agent_tasks SET status = 'PAUSED' WHERE vault_id = ? AND title = ?").run(id,"Rent");
  assert.match(await ask("Show autopilot"),/unavailable/);
  assert.match(await ask("Disable autopilot"),/off/);
  const third=await service.fundMainVault(id,3000);
  assert.equal(third.transactions.filter(t=>t.metadata?.autopilotKobo).length,2);
});

it("keeps every kobo accounted for, including partial buffers",async()=>{
  const {id,service}=await moneyFixture();
  const {tasks}=await service.getDashboardSnapshot(id);
  for(const cash of [0,1,13,10001,650099,4500000,5000001]){
    const split=allocate(tasks,cash,{ids:[tasks[0].id],buffer:10001});
    assert.equal(split.buffer+split.remaining+split.rows.reduce((n,r)=>n+r.assigned,0),cash);
    assert.equal(split.short,Math.max(0,3900000+10001-cash));
  }
});

it("Emergency Mode protects named essentials and priorities in a read-only scenario",async()=>{
  const {service,id,ask}=await moneyFixture();
  await service.fundMainVault(id,40000);
  const before=await service.getDashboardSnapshot(id);
  assert.match(await ask("Emergency mode"),/₦6,000 left/);
  assert.match(await ask("I lost my job"),/₦6,000 left/);
  assert.match(await ask("Emergency mode with ₦20,000"),/short by ₦14,000/);
  assert.match(await ask("Emergency mode with ₦0"),/short by ₦34,000/);
  assert.match(await ask("Emergency mode with $100"),/Try/);
  await ask("Enable autopilot: Spotify; keep ₦5,000");
  assert.match(await ask("Emergency mode"),/₦1,000 left/);
  const after=await service.getDashboardSnapshot(id);
  assert.deepEqual(after.tasks,before.tasks);
  assert.deepEqual(after.transactions,before.transactions);
  assert.deepEqual(after.vault,before.vault);
});

it("keeps the prior order when two bills share a name and rolls back a failed ledger write",async()=>{
  const {service,id,ask,db}=await moneyFixture();
  await ask("Enable autopilot: Food");
  await service.createTask(id,{title:"Rent",tag:"Bills",taskType:"RECURRING_BILL",schedule:"MONTHLY_1ST",recipients:[{name:"Test",identifier:"123",amountNgn:10000}]});
  assert.match(await ask("Enable autopilot: Rent"),/No settings changed/);
  assert.match(await ask("Show Autopilot"),/is on/);
  const before=await service.getDashboardSnapshot(id);
  await db.db.prepare("CREATE TRIGGER fail_log BEFORE INSERT ON ledger_transactions BEGIN SELECT RAISE(ABORT, 'fixture failure'); END").run();
  await assert.rejects(service.fundMainVault(id,10000),/fixture failure/);
  const after=await service.getDashboardSnapshot(id);
  assert.equal(after.vault.mainBalanceNgn,before.vault.mainBalanceNgn);
  assert.deepEqual(after.transactions,before.transactions);
});

const monday = Date.parse("2026-12-14T12:00:00Z");
async function insightsFixture() {
  const {db,service,snapshot} = await setup();
  const id = snapshot.vault.id;
  const other = (await service.createEmptyVault("Ben")).vault.id;
  const ask = async (q:string, at=monday, account=id) =>
    (await personalReply(db.db,account,q,at))?.text ?? "";
  const add = async (stamp:string,n:number,kind="CARD_CHARGE",status="SETTLED",account=id,
    title="Approved Spotify on Music (•••• 1234)") =>
    db.db.prepare("INSERT INTO ledger_transactions (id,vault_id,kind,title,amount_ngn,amount_xlm,tag,status,created_at) VALUES (?,?,?,?,?,0,?,?,?)")
      .run(db.generateId("tx"),account,kind,title,n,"Music",status,new Date(stamp).toISOString());
  return {ask,add,db,id,other,service};
}

it("saves only explicit targets and supports selective deletion per account", async () => {
  const {ask,other} = await insightsFixture();
  for (const bad of ["remember my PIN is 1234","remember my weekly budget is ₦1,00","remember my weekly budget is ₦0","remember my weekly budget is ₦10?"])
    assert.doesNotMatch(await ask(bad),/Saved|1234/);
  assert.match(await ask("Show Bob memory"),/No saved goals/);
  assert.match(await ask("Remember my weekly spending limit is ₦25,000"),/Saved/);
  assert.match(await ask("Remember I want to save NGN 52,000 monthly"),/52,000/);
  assert.match(await ask("What do you remember about me?"),/25,000[\s\S]*52,000/);
  assert.match(await ask("Weekly report"),/12,000 per week/);
  assert.match(await ask("Bob memory",monday,other),/No saved goals/);
  assert.match(await ask("Forget my weekly spending limit"),/52,000/);
  assert.match(await ask("How much can I spend this week?"),/No weekly limit/);
  assert.match(await ask("Forget my goals"),/No saved goals/);
});

it("delivers one opted-in greeting per UTC week even for simultaneous requests", async () => {
  const {ask,other} = await insightsFixture();
  assert.equal(await ask("hello"),"");
  await ask("Enable weekly reports");
  assert.match(await ask("Weekly report"),/Weekly Bob Report/);
  assert.equal((await Promise.all([ask("hello"),ask("hello")])).filter(Boolean).length,1);
  assert.equal(await ask("hello",monday,other),"");
  assert.equal(await ask("hello",Date.parse("2026-12-20T23:59:59Z")),"");
  assert.match(await ask("hello",Date.parse("2026-12-21T00:00:00Z")),/weekly check-in/);
  await ask("Disable weekly reports");
  assert.equal(await ask("hello",monday+14*86400000),"");
  await ask("Enable weekly reports");
  assert.match(await ask("Clear Bob memory"),/reports: off/);
});

it("reports past the dashboard page, isolates accounts and separates current spending", async () => {
  const {ask,add,other} = await insightsFixture();
  await ask("Remember my weekly budget is ₦50");
  await add("2026-12-06T23:59:59Z",10);
  for(let i=0;i<41;i++) await add("2026-12-07",1);
  await add("2026-12-13T23:59:59Z",2.5,"TASK_BATCH_PAYOUT","SIMULATED");
  await add("2026-12-10",500,"VAULT_FUND");
  await add("2026-12-10",900,"CARD_ALLOCATION");
  await add("2026-12-10",900,"CARD_CHARGE","BLOCKED");
  await add("2026-12-10",900,"BOB_WALLET_SIMULATION","SIMULATED");
  await add("2026-12-10",900,"CARD_CHARGE","SETTLED",other);
  await add("2026-12-14",60);
  const report = await ask("Weekly report");
  assert.match(report,/Top-ups: ₦500. Spending: ₦43.50/);
  assert.match(report,/₦33.50 more/);
  assert.match(report,/₦6.50 remaining/);
  assert.match(await ask("Check my weekly budget"),/₦10 over/);
  assert.match(await ask("How much did I spend last week?"),/43.50 across 42/);
});

it("replays calendar months and exact merchant scenarios without changing the ledger",async()=>{
  const {ask,add,id} = await insightsFixture();
  await add("2026-10-31",5);
  await add("2026-11-01",10);
  await add("2026-11-30",20,"TASK_BATCH_PAYOUT","SETTLED",id,'Executed "Rent" (1 ops · Bills)');
  await add("2026-12-01",100);
  const before=await ask("Time machine last month");
  assert.match(before,/₦30 across 2/);
  assert.match(before,/Previous period: ₦5/);
  assert.match(await ask("What if I hadn’t paid for Spotify last month?"),/from ₦30 to ₦20/);
  assert.match(await ask("What if I skipped Rent last month?"),/Difference: ₦20/);
  assert.match(await ask("What if I skipped Spot last month?"),/No matching/);
  assert.equal(await ask("Where did my money go last month?"),before);
});

it("keeps bills, balance and the Autopilot buffer in the same units over year end",async()=>{
  const {ask,id,service} = await insightsFixture();
  await service.fundMainVault(id,50000);
  for (const [title,schedule,amountNgn] of [
    ["Food","WEEKLY",4000],["Rent","MONTHLY_1ST",30000],["Music","MONTHLY_28TH",1000]
  ] as const) {
    await service.createTask(id,{title,tag:"Bills",taskType:"RECURRING_BILL",schedule,
      recipients:[{name:"Test",identifier:"0123456789",amountNgn}]});
  }
  assert.match((await service.bobMoneyTools(id,"Enable Autopilot: Food > Rent; keep ₦5,000"))!.text,/enabled/);
  assert.match(await ask("Weekly report"),/₦4,000 for Food[\s\S]*₦41,000 left/);
  assert.match(await ask("Weekly report",Date.parse("2026-12-31")),/₦35,000 for Food, Music, Rent[\s\S]*₦10,000 left/);
});

it("handles short follow-up crypto price queries like 'what about sol'", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ solana: { usd: 142.5, usd_market_cap: 68_000_000_000 } }),
  );
  const { snapshot } = await setup();
  for (const phrase of ["what about sol", "how about solana?", "and sol?"]) {
    const reply = await buildBobReplyAsync(phrase, snapshot);
    assert.match(reply.text, /Solana \(SOL\).*142\.5/);
  }
});
