import { Buffer } from "buffer";
import { PublicKey, SystemProgram, Transaction, TransactionInstruction, VersionedTransaction, type Connection } from "@solana/web3.js";
import { MAX_NETWORK_FEE } from "./solanaCheckout";

const key = (s: string) => new PublicKey(s);
const token = key("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const associated = key("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
const sol = key("So11111111111111111111111111111111111111112");
const usdc = key("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
// Raydium Devnet CPMM. No server-provided instructions, mints or recipients.
const program = key("DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb");
const pool = key("GoZmddUBTdiyRoGZSfxwX8p5ZNoVhDo42YN996JdDwoi");
const authority = key("CXniRufdq5xL8t8jZAPxsPZDpuudwuJSPWnbcD5Y5Nxq");
const config = key("5MxLgy9oPdTC3YgkiePHqr3EoCRD9uLVYRQS2ANAs7wy");
const solVault = key("27BrJmur5Yyr3sdy3tahMEgmxHHfL37rZrbgG6UVDLWj");
const usdVault = key("8DqEa86tbnLEg77DbkK59aEwobuGG9oDg7A3gZbq8yYd");
const observation = key("CvAn1Ux7rgyNt5WJSZ7GSHm8h8LpJ9kZBxZ6qh1m3tM");
export type Asset = "SOL" | "USDC";
export const opposite = (asset: Asset) => asset === "SOL" ? "USDC" : "SOL";
const decimals = (asset: Asset) => asset === "SOL" ? 9 : 6;
export function units(value: string, asset: Asset) {
  const [whole, fraction = ""] = value.trim().split(".");
  if (!/^\d{1,6}(?:\.\d+)?$/.test(value.trim()) || fraction.length > decimals(asset))
    throw Error("Enter a positive " + asset + " amount with up to " + decimals(asset) + " decimal places.");
  const n = BigInt(whole + fraction.padEnd(decimals(asset), "0"));
  if (!n) throw Error("Enter an amount above zero.");
  return n;
}
export function display(n: bigint, asset: Asset) {
  const s = n.toString().padStart(decimals(asset) + 1, "0");
  return (s.slice(0, -decimals(asset)) + "." + s.slice(-decimals(asset))).replace(/\.?0+$/, "") + " " + asset;
}
const account = (pubkey: PublicKey, isWritable = false, isSigner = false) => ({pubkey,isWritable,isSigner});
const amount = (n: bigint) => { const b = Buffer.alloc(8); new DataView(b.buffer,b.byteOffset,8).setBigUint64(0,n,true); return b; };
const read = (bytes: Uint8Array) => new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getBigUint64(64,true);
export async function quoteSwap(rpc: Connection, owner: PublicKey, from: Asset, value: string) {
  const input = units(value, from);
  const forward = from === "SOL";
  const [ata] = PublicKey.findProgramAddressSync([owner.toBuffer(),token.toBuffer(),usdc.toBuffer()],associated);
  const seed = crypto.randomUUID().replace(/-/g, "");
  const temp = await PublicKey.createWithSeed(owner, seed, token);
  const [genesis, rent, block, balances] = await Promise.all([
    rpc.getGenesisHash(),rpc.getMinimumBalanceForRentExemption(165),rpc.getLatestBlockhash("confirmed"),
    rpc.getMultipleAccountsInfo([owner,ata],"confirmed")
  ]);
  if (genesis !== "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG") throw Error("Solana Devnet required.");
  const before = balances[1] ? read(balances[1].data) : 0n;
  if (!forward && before < input) throw Error("Insufficient Devnet USDC.");
  const deposit = balances[1] ? 0 : rent;
  const build = (minimum: bigint) => {
    const tx = new Transaction({...block,feePayer:owner});
    if (deposit) tx.add(new TransactionInstruction({programId:associated, data:Buffer.from([1]),
      keys:[account(owner,true,true),account(ata,true),account(owner),account(usdc),account(SystemProgram.programId),account(token)]}));
    // Temporary wrapped SOL is owned by the signer and closed back to them atomically.
    tx.add(SystemProgram.createAccountWithSeed({fromPubkey:owner,basePubkey:owner,seed,newAccountPubkey:temp,
      programId:token,space:165,lamports:rent+(forward?Number(input):0)}),
      new TransactionInstruction({programId:token,keys:[account(temp,true),account(sol)],
        data:Buffer.concat([Buffer.from([18]),owner.toBuffer()])}),
      new TransactionInstruction({programId:program,keys:[account(owner,false,true),account(authority),account(config),account(pool,true),
        account(forward?temp:ata,true),account(forward?ata:temp,true),account(forward?solVault:usdVault,true),
        account(forward?usdVault:solVault,true),account(token),account(token),account(forward?sol:usdc),
        account(forward?usdc:sol),account(observation,true)],
        data:Buffer.concat([Buffer.from("8fbe5adac41e33de","hex"),amount(input),amount(minimum)])}),
      new TransactionInstruction({programId:token,keys:[account(temp,true),account(owner,true),account(owner,false,true)],data:Buffer.from([9])}));
    return tx;
  };
  const preview = build(1n);
  // Keep wrapped output open only in the unsigned preview so its exact amount can be read.
  if (!forward) preview.instructions.pop();
  const fee = await preview.getEstimatedFee(rpc);
  if (fee == null || fee > MAX_NETWORK_FEE) throw Error("Network fee unavailable or too high.");
  if ((balances[0]?.lamports ?? 0) < fee+rent+deposit+(forward?Number(input):0)) throw Error("Insufficient Devnet SOL for the swap, network fee and account deposits.");
  const result = await rpc.simulateTransaction(new VersionedTransaction(preview.compileMessage()),{
    commitment:"confirmed",accounts:{encoding:"base64",addresses:[ata.toBase58(),temp.toBase58()]}
  });
  if (result.value.err || !result.value.accounts?.[0]) throw Error("Devnet could not quote this swap. Try another amount.");
  const after = read(Buffer.from(result.value.accounts[0].data[0],"base64"));
  const output = forward ? after-before : read(Buffer.from(result.value.accounts[1]!.data[0],"base64"));
  const minimum = output * 995n / 1000n;
  if (minimum <= 0n) throw Error("Amount too small to quote.");
  const tx = build(minimum);
  return {from,input,output,minimum,fee,deposit,rent,owner,block,tx,message:tx.serializeMessage().toString("base64"),expires:Date.now()+30000};
}
export type SwapQuote = Awaited<ReturnType<typeof quoteSwap>>;
export function checkSignature(q: SwapQuote, signed: Transaction) {
  if (Date.now() >= q.expires) throw Error("Quote expired. Review a fresh quote.");
  if (signed.serializeMessage().toString("base64") !== q.message || !signed.verifySignatures())
    throw Error("The wallet did not sign the reviewed swap.");
}

export type SwapRecord = {
  signature: string; message: string; owner: string; from: Asset;
  input: string; minimum: string; deposit: number; lastValidBlockHeight: number;
};

export async function receipt(rpc: Connection, record: SwapRecord) {
  const result = await rpc.getTransaction(record.signature, {commitment:"confirmed"});
  if (!result) {
    if (await rpc.getBlockHeight("finalized") > record.lastValidBlockHeight) {
      const {value} = await rpc.getSignatureStatuses([record.signature],{searchTransactionHistory:true});
      if (!value[0]) return {error:"Blockhash expired without a recorded swap. Check Explorer before trying again."};
    }
    return null;
  }
  const {meta,transaction} = result;
  if (!meta || transaction.signatures[0] !== record.signature ||
    Buffer.from(transaction.message.serialize()).toString("base64") !== record.message ||
    transaction.message.accountKeys[0].toBase58() !== record.owner)
    throw Error("Receipt could not be verified.");
  if (meta.err) return {error:"Swap failed on Devnet. A network fee may still apply."};
  const balance = (rows: typeof meta.postTokenBalances) =>
    BigInt(rows?.find(row=>row.mint===usdc.toBase58() && row.owner===record.owner)?.uiTokenAmount.amount ?? "0");
  const usdChange = balance(meta.postTokenBalances)-balance(meta.preTokenBalances);
  const solChange = BigInt(meta.postBalances[0])-BigInt(meta.preBalances[0])+BigInt(meta.fee);
  const forward = record.from === "SOL";
  const output = forward ? usdChange : solChange;
  // An idempotent ATA creation costs nothing if another transaction created it first.
  const cost = -solChange - BigInt(record.input);
  if (output < BigInt(record.minimum) || meta.fee > MAX_NETWORK_FEE ||
      (forward ? cost !== 0n && cost !== BigInt(record.deposit) : -usdChange !== BigInt(record.input)))
    throw Error("The confirmed balances differ from the quote. Check Explorer.");
  return {received:display(output,opposite(record.from)),fee:display(BigInt(meta.fee),"SOL")};
}

