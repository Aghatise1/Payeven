import assert from "node:assert/strict";
import test from "node:test";
import { chatFollowUp, previousPayout, projectCommand, projectReply } from "./projectChat";
import { parseStellarReceiptMessage } from "./stellarReceipt";

const rows=["Video","Caterer","Decorator","DJ"].map((role,i)=>({
  role,amount:String(10*(i+1)),address:"G"+"ABCD"[i].repeat(55)
}));
const paid={id:"1",projectId:"2",name:"Wedding",due:"",asset:"XLM",total:"100.0000000",state:"confirmed",hash:"a".repeat(64),rows};
const text="Create project: Wedding. Pay now:\n\n"+rows.map(r=>r.role+" "+r.amount+" XLM "+r.address).join("\n\n");
test("same project with edited wallets points to the original, never a new receipt",()=>{
  assert.equal(projectCommand(text),text.replace("project:","project"));
  assert.match(previousPayout(text.replace(/G[A-D]{55}/g,"G"+"Z".repeat(55)),[paid])!,/None of these/);
  assert.equal(previousPayout(text.replace("Wedding","Party"),[paid]),undefined);
  assert.equal(previousPayout(text,[{...paid,state:"scheduled"}]),undefined);
  const history=[{role:"user",text},{role:"agent",text:previousPayout(text,[paid])!}];
  assert.match(chatFollowUp("thank you so much!",history)?.answer ?? "",/original Wedding receipt/);
  assert.equal(chatFollowUp("Who did you pay?",history)?.name,"Wedding");
  assert.equal(chatFollowUp("Who did you pay?",[]),undefined);
  assert.equal(chatFollowUp("Thanks, send it",history),undefined);
});
test("stored receipt preserves four roles, full wallets, amounts and hash",()=>{
  const receipt=parseStellarReceiptMessage(projectReply(paid,true));
  assert.equal(receipt?.status,"confirmed");
  assert.match(receipt!.title,/Original payout for Wedding/);
  assert.deepEqual(receipt?.recipients,rows);
  assert.equal(receipt?.txHash,paid.hash);
  assert.doesNotMatch(projectReply({...paid,state:"pending"}),/Confirmed on Stellar/);
});

test("acknowledgements keep the receipt context without claiming unverified settlement",()=>{
  const prompt={role:"user",text:text.replace("Create project: Wedding.","Please create a project called Wedding and")};
  const history=[prompt,{role:"agent",text:projectReply(paid)}];
  assert.match(chatFollowUp("it worked!",history)?.answer ?? "",/Projects and select Wedding/);
  assert.equal(chatFollowUp("who did you pay?",[...history,{role:"user",text:"it worked"}])?.name,"Wedding");
  assert.doesNotMatch(chatFollowUp("it worked",[prompt])?.answer ?? "",/receipt|confirmed/i);
});

test("restored Ask First swaps retain wallet, pair and recorded outcome",()=>{
  for(const wallet of ["Freighter","PayEven"]) for(const state of ["confirmed","failed","unknown","pending"]){
    const receipt=parseStellarReceiptMessage("10 XLM to USDC swap on "+wallet+" Testnet: "+state+". Transaction: "+paid.hash);
    assert.equal(receipt?.isSwap,true);
    assert.equal(receipt.status,state==="unknown"?"pending":state);
    assert.equal(receipt.swapSummary,"10 XLM to USDC via "+wallet);
    assert.deepEqual(receipt.recipients,[]);
  }
});
