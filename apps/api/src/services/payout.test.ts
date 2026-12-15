import { Account, Keypair, type Transaction } from "@stellar/stellar-sdk";
import { it } from "node:test";
import assert from "node:assert/strict";
import { StellarTestnetProvider, payoutStroops } from "../providers/stellar.js";
import { type TaskRecipient } from "@payfair/shared";

function fixture() {
  const source=Keypair.random();
  const provider=new StellarTestnetProvider();
  const testnet:Transaction[]=[];
  const server={
    loadAccount:async()=>new Account(source.publicKey(),"1"),
    fetchBaseFee:async()=>100,
    submitTransaction:async(tx:Transaction)=>{
      testnet.push(tx);
      return {successful:true,hash:tx.hash().toString("hex")};
    }
  };
  Object.assign(provider,{server});
  const pay=(recipients:TaskRecipient[])=>provider.submitAtomicBatchPayout({
    mainSecretKey:source.secret(),recipients,tag:"Bills"
  });
  return {testnet,server,pay};
}
function row(amountNgn:number) {
  return {name:"Test",identifier:"test",stellarAddress:Keypair.random().publicKey(),amountNgn};
}
for(const n of [1,21,50]) it("matches every destination and amount for "+n+" recipients",async()=>{
  const {pay,testnet}=fixture();
  const rows=Array.from({length:n},(_,i)=>row(i===0?1:i===1?150000:420));
  assert.ok((await pay(rows)).settledOnChain);
  assert.equal(testnet.length,1);
  assert.equal(testnet[0].operations.length,n);
  assert.equal(Number(testnet[0].fee),100*n);
  testnet[0].operations.forEach((op,i)=>{
    assert.ok(op.type==="payment");
    assert.equal(op.destination,rows[i].stellarAddress);
    assert.equal(op.amount,i===0?"0.0023810":i===1?"357.1428571":"1.0000000");
  });
});
it("keeps bank simulations local and refuses incomplete or malformed batches",async()=>{
  const {pay,testnet}=fixture();
  const bank={name:"Bill",identifier:"08001111222",amountNgn:4500};
  assert.equal((await pay([bank])).settledOnChain,false);
  for(const group of [[],[row(1),bank],[{...bank,stellarAddress:"G".repeat(56)}],Array(51).fill(row(50))])
    await assert.rejects(pay(group));
  for(const x of [0,-1,NaN,Infinity,0.001])assert.throws(()=>payoutStroops(x));
  assert.equal(testnet.length,0);
});
it("never marks an unrelated hash as the submitted transaction",async()=>{
  const {server,pay}=fixture();
  server.submitTransaction=async()=>({successful:true,hash:"unrelated"});
  await assert.rejects(pay([row(500)]),/did not confirm/);
});
