import test from "node:test";
import assert from "node:assert/strict";
import {Keypair, SystemProgram, type Connection} from "@solana/web3.js";
import {units,display,quoteSwap,checkSignature,receipt,type SwapRecord} from "./devnetSwap";

test("preserve atomic precision and reject ambiguous amounts",()=>{
  assert.equal(units("0.000000001","SOL"),1n);
  assert.equal(display(units("10.001000","USDC"),"USDC"),"10.001 USDC");
  for(const amount of ["0","-2","3e3","0.0000001","$2","1.0.1",""]) assert.throws(()=>units(amount,"USDC"));
});
const signer=Keypair.generate();
const owner=signer.publicKey;
function token(value:bigint){
  const data=Buffer.alloc(165);
  data.writeBigUInt64LE(value,64);
  return data;
}
function fixture(){
  return {
    getGenesisHash:async()=>"EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
    getMinimumBalanceForRentExemption:async()=>2039280,
    getLatestBlockhash:async()=>({blockhash:Keypair.generate().publicKey.toBase58(),lastValidBlockHeight:100}),
    getMultipleAccountsInfo:async()=>[{lamports:1000000000},{data:token(1000000n)}],
    getFeeForMessage:async()=>({value:5000}),
    simulateTransaction:async()=>({value:{err:null,accounts:[1500000n,250000n].map(n=>({data:[token(n).toString("base64"),"base64"]}))}}),
  } as unknown as Connection;
}
test("wrong chain and insufficient funds cannot produce quotes",async()=>{
  const rpc=fixture();
  await assert.rejects(quoteSwap(rpc,owner,"USDC","2"),/Insufficient/);
  await assert.rejects(quoteSwap(rpc,owner,"SOL","1"),/Insufficient/);
  rpc.getGenesisHash=async()=>"mainnet";
  await assert.rejects(quoteSwap(rpc,owner,"SOL","0.1"),/Devnet required/);
});
test("both swap directions enforce slippage and bind the review to the signed message",async()=>{
  for(const from of ["SOL","USDC"] as const){
    const q=await quoteSwap(fixture(),owner,from,"0.1");
    assert.equal(q.minimum,from==="SOL"?497500n:248750n);
    const swap=q.tx.instructions.at(-2)!;
    assert.equal(swap.data.readBigUInt64LE(16),q.minimum);
    assert.throws(()=>checkSignature(q,q.tx));
    q.tx.sign(signer);
    checkSignature(q,q.tx);
    assert.throws(()=>checkSignature({...q,expires:0},q.tx),/expired/);
    q.tx.add(SystemProgram.transfer({fromPubkey:owner,toPubkey:Keypair.generate().publicKey,lamports:1}));
    q.tx.sign(signer);
    assert.throws(()=>checkSignature(q,q.tx),/reviewed/);
  }
});
test("verify net debit, mint, minimum output, fee, signature and confirmation",async()=>{
  const rpc=fixture();
  const q=await quoteSwap(rpc,owner,"SOL","0.1");
  const record:SwapRecord={from:q.from,signature:"example",owner:owner.toBase58(),input:String(q.input),minimum:String(q.minimum),message:q.message,deposit:0,lastValidBlockHeight:100};
  const row={owner:record.owner,mint:"4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",uiTokenAmount:{amount:"500000"}};
  const meta={err:null as null|string,fee:5000,preBalances:[1000000000],postBalances:[899995000],postTokenBalances:[row]};
  const transaction={signatures:["example"],message:q.tx.compileMessage()};
  Object.assign(rpc,{getTransaction:async()=>({meta,transaction})});
  assert.equal((await receipt(rpc,record))?.received,"0.5 USDC");
  await assert.rejects(receipt(rpc,{...record,signature:"wrong"}));
  await assert.rejects(receipt(rpc,{...record,input:"1"}));
  row.uiTokenAmount.amount="1";
  await assert.rejects(receipt(rpc,record));
  meta.err="failed";
  assert.ok((await receipt(rpc,record))?.error);
  Object.assign(rpc,{getTransaction:async()=>null,getBlockHeight:async()=>99});
  assert.equal(await receipt(rpc,record),null);
});
