import {signStellarTransactionWithFreighter} from "./freighter";

export * from "@payfair/shared/testnetSwap";
import type {SwapQuote} from "@payfair/shared/testnetSwap";
const horizon="https://horizon-testnet.stellar.org";
export async function submitSwap(q:SwapQuote){
  const sdk=await import("@stellar/stellar-sdk");
  const check=()=>{if(Date.now()>=q.expires*1000)throw Error("Quote expired. Request a fresh quote.");};
  check();
  const signed=await signStellarTransactionWithFreighter(q.xdr,sdk.Networks.TESTNET,q.address);
  if(!signed.signedXdr)throw Error(signed.error||"Signature declined.");
  check();
  const tx=sdk.TransactionBuilder.fromXDR(signed.signedXdr,sdk.Networks.TESTNET);
  if(tx.hash().toString("hex")!==q.hash || !tx.signatures.length || (signed.signerAddress && signed.signerAddress!==q.address))
    throw Error("Wallet response did not match the reviewed swap.");
  try {
    const r=await fetch(horizon+"/transactions",{method:"POST",body:new URLSearchParams({tx:signed.signedXdr}),signal:AbortSignal.timeout(20000)});
    const result=await r.json();
    if(r.ok && result.successful===true && result.hash===q.hash && result.ledger>0)return "confirmed";
    if(r.status===400 && result.extras?.result_codes?.transaction==="tx_failed")return "failed";
  }catch{/* Never replay an ambiguous submission. */}
  return "unknown";
}
