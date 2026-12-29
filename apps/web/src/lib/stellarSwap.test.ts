import test from "node:test";
import assert from "node:assert/strict";
import {TransactionBuilder,Networks,Keypair} from "@stellar/stellar-sdk";
import {issuer,parseSwap,quoteSwap,units} from "./stellarSwap";

test("Bob limits swaps to explicit two-way Testnet requests",()=>{
  assert.deepEqual(parseSwap("swap 10 xlm to usdc"),{amount:"10",from:"XLM"});
  assert.deepEqual(parseSwap("Convert 2.5 USDC into XLM"),{amount:"2.5",from:"USDC"});
  for(const text of ["don't swap 10 XLM to USDC","swap 1 USDC to BTC","swap 1 XLM to XLM","swap 1 XLM to USDC tomorrow"])assert.equal(parseSwap(text),null);
  for(const n of ["-1","1e2","0.00000001"])assert.throws(()=>units(n));
});

test("unsigned swap returns to the same account, honours limits and rejects missing liquidity",async t=>{
  const address=Keypair.random().publicKey();
  const line={asset_code:"USDC",asset_issuer:issuer,is_authorized:true,limit:"100",balance:"12",selling_liabilities:"3",buying_liabilities:"0"};
  const row={source_asset_type:"credit_alphanum4",source_asset_code:"USDC",source_asset_issuer:issuer,source_amount:"5",destination_asset_type:"native",destination_amount:"10",path:[{asset_type:"credit_alphanum4",asset_code:"TEST",asset_issuer:issuer}]};
  const input={from:"USDC",amount:"5"} as const;
  t.mock.method(globalThis,"fetch",async(url:string)=>Response.json(url.includes("/accounts/")?{id:address,sequence:"2",balances:[line]}:{_embedded:{records:[row]}}));
  const q=await quoteSwap(address,input,10000n);
  const tx=TransactionBuilder.fromXDR(q.xdr,Networks.TESTNET);
  assert.equal(tx.signatures.length,0);
  assert.equal(tx.fee,"10000");
  assert.equal(tx.operations.length,1);
  const op=tx.operations[0];
  assert.ok(op.type==="pathPaymentStrictSend");
  assert.equal(op.destination,address);
  assert.equal(op.destMin,"9.9500000");
  assert.equal(op.path?.[0].getCode(),"TEST");
  await assert.rejects(quoteSwap(address,input,9999n),/unallocated/);
  await assert.rejects(quoteSwap(address,{...input,amount:"10"},10000n),/available USDC/);
  line.is_authorized=false;
  await assert.rejects(quoteSwap(address,input,10000n),/trustline/);
  line.is_authorized=true;
  row.source_asset_issuer=address;
  await assert.rejects(quoteSwap(address,input,10000n),/liquidity/);
});
import {freighterSwapAccount} from "./freighter";

test("Ask First opens without requesting access and prices the account chosen in Freighter",async()=>{
  const calls:boolean[]=[];
  const address=Keypair.random().publicKey();
  const connect=async(ask:boolean)=>{calls.push(ask);return ask?{connected:true,publicKey:address}:{connected:false};};
  const testnet=async()=>({networkPassphrase:Networks.TESTNET});
  assert.equal(await freighterSwapAccount(false,connect,testnet),undefined);
  assert.equal(await freighterSwapAccount(true,connect,testnet),address);
  assert.deepEqual(calls,[false,true]);
  await assert.rejects(freighterSwapAccount(true,connect,async()=>({networkPassphrase:Networks.PUBLIC})),/Testnet/);
  await assert.rejects(freighterSwapAccount(true,async()=>({connected:false,error:"Declined"}),testnet),/Declined/);
});

test("each new swap quote follows the current Testnet account",async()=>{
  const first=Keypair.random().publicKey(),second=Keypair.random().publicKey();
  let current=first;
  const read=()=>freighterSwapAccount(false,async()=>({connected:true,publicKey:current}),async()=>({networkPassphrase:Networks.TESTNET}));
  assert.equal(await read(),first);
  current=second;
  assert.equal(await read(),second);
});
