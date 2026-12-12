import {test} from "node:test";
import assert from "node:assert/strict";
import {createRateFeed} from "./naira.js";
import {bobWalletReply,readWalletApproval} from "./bobWallet.js";

test("shares concurrent requests, labels outages and stops using old rates",async t=>{
  let now = Date.now();
  t.mock.method(Date,"now",()=>now);
  const feed = createRateFeed();
  let count=0;
  t.mock.method(globalThis,"fetch",async()=>++count===1 ?
    Response.json({date:new Date(now).toISOString().slice(0,10),rate:1402.34,base:"USD",quote:"NGN"}) :
    Response.json({rate:0}));
  const rates=await Promise.all([feed(),feed()]);
  assert.equal(count,1);
  assert.equal(rates[0]?.rate,1402.34);
  now+=16*60000;
  assert.equal((await feed())?.cached,true);
  now+=86400000;
  assert.equal(await feed(),null);
});

test("uses the published rate in both directions and locks the debit",async t=>{
  t.mock.method(globalThis,"fetch",async(url:string)=>Response.json(url.includes("frankfurter") ?
    {date:new Date().toISOString().slice(0,10),rate:1391.78,base:"USD",quote:"NGN"} : {bitcoin:{usd:50000}}));
  assert.match((await bobWalletReply("demo","How much is $10 in naira?"))!.text,/13,917.80/);
  assert.match((await bobWalletReply("demo","convert ₦13,917.80 to USD"))!.text,/^\$10.00/);
  const a=(await bobWalletReply("demo","buy BTC with $10"))!.actions[0];
  if(a.kind!=="review_wallet") assert.fail();
  assert.equal(readWalletApproval<{amountNgn:number}>("demo",a.token)?.details.amountNgn,13917.8);
  const b=(await bobWalletReply("demo","buy BTC with ₦15,500"))!.actions[0];
  if(b.kind!=="review_wallet") assert.fail();
  assert.equal(b.amountNgn,15500);
});
