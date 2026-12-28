export const issuer="GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const horizon="https://horizon-testnet.stellar.org";
const fee=10000n;
export type SwapInput={amount:string;from:"XLM"|"USDC"};
export function parseSwap(text:string):SwapInput|null {
  const match=/^(?:swap|convert|exchange)\s+(\d+(?:\.\d{1,7})?)\s*(XLM|USDC)\s+(?:to|for|into)\s+(USDC|XLM)\.?$/i.exec(text.trim());
  if(!match || match[2].toUpperCase()===match[3].toUpperCase()) return null;
  return {amount:match[1],from:match[2].toUpperCase()==="XLM"?"XLM":"USDC"};
}
export function units(amount:string){
  if(!/^\d{1,12}(\.\d{1,7})?$/.test(amount)) throw Error("Use up to seven decimal places.");
  const [whole,fraction=""]=amount.split(".");
  const n=BigInt(whole+fraction.padEnd(7,"0"));
  if(n>9223372036854775807n)throw Error("Amount too large.");
  return n;
}
function format(n:bigint){
  return String(n/10000000n)+"."+String(n%10000000n).padStart(7,"0");
}
async function read(path:string){
  const r=await fetch(horizon+path,{signal:AbortSignal.timeout(12000),cache:"no-store"});
  if(!r.ok)throw Error("Stellar Testnet is unavailable. Try again later.");
  return r.json();
}
export async function quoteSwap(address:string,input:SwapInput,available:bigint){
  const native=input.from==="XLM";
  const send=units(input.amount);
  if(!send)throw Error("Enter a positive amount.");
  if(available<fee+(native?send:0n)) throw Error("Insufficient unallocated XLM after reserves, project budgets and fees.");
  const source=native?"source_asset_type=native":"source_asset_type=credit_alphanum4&source_asset_code=USDC&source_asset_issuer="+issuer;
  const [account,result,sdk]=await Promise.all([
    read("/accounts/"+encodeURIComponent(address)),
    read("/paths/strict-send?"+source+"&source_amount="+format(send)+"&destination_assets="+(native?"USDC%3A"+issuer:"native")),
    import("@stellar/stellar-sdk")
  ]);
  if(account.id!==address)throw Error("Check your Freighter account.");
  const line=account.balances.find((b:{asset_code:string;asset_issuer:string})=>b.asset_code==="USDC" && b.asset_issuer===issuer);
  if(!line?.is_authorized)throw Error("Add the Testnet USDC trustline to this account before swapping.");
  if(!native && send>units(line.balance)-units(line.selling_liabilities))throw Error("Insufficient available USDC.");
  const asset=(a:string,code:string,key:string,isXlm:boolean)=>isXlm?a==="native":a==="credit_alphanum4" && code==="USDC" && key===issuer;
  let best=0n;
  let path:InstanceType<typeof sdk.Asset>[]=[];
  const usd=new sdk.Asset("USDC",issuer),xlm=sdk.Asset.native();
  for(const row of result._embedded.records){
    if(!Array.isArray(row.path) || row.path.length>5 || units(row.source_amount)!==send ||
       !asset(row.source_asset_type,row.source_asset_code,row.source_asset_issuer,native) ||
       !asset(row.destination_asset_type,row.destination_asset_code,row.destination_asset_issuer,!native))continue;
    const value=units(row.destination_amount);
    if(value<=best)continue;
    try {
      const via=row.path.map((a:{asset_type:string;asset_code:string;asset_issuer:string})=>{
        if(!["credit_alphanum4","credit_alphanum12"].includes(a.asset_type))throw Error();
        const token=new sdk.Asset(a.asset_code,a.asset_issuer);
        if(token.equals(usd)||token.isNative())throw Error();
        return token;
      });
      path=via;
      best=value;
    }catch{continue;}
  }
  if(!best)throw Error("No Testnet liquidity for this amount. Try a smaller amount later.");
  if(native && best>units(line.limit)-units(line.balance)-units(line.buying_liabilities))throw Error("This exceeds your USDC trustline limit.");
  const minimum=format((best*995n+999n)/1000n);
  const expires=Math.floor(Date.now()/1000)+60;
  const tx=new sdk.TransactionBuilder(new sdk.Account(address,account.sequence),{
    fee:String(fee),networkPassphrase:sdk.Networks.TESTNET,timebounds:{minTime:0,maxTime:expires}
  }).addOperation(sdk.Operation.pathPaymentStrictSend({
    sendAsset:native?xlm:usd,sendAmount:format(send),destination:address,
    destAsset:native?usd:xlm,destMin:minimum,path
  })).build();
  return {address,input,route:path.map(token=>token.getCode()),expected:format(best),minimum,expires,xdr:tx.toXDR(),hash:tx.hash().toString("hex")};
}
export type SwapQuote=Awaited<ReturnType<typeof quoteSwap>>;
