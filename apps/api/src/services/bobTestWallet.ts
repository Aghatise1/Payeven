import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {issuer,quoteSwap,units,type SwapInput} from "@payfair/shared/testnetSwap";
import { Account, Asset, Transaction, Keypair, Networks, Operation, StrKey, TransactionBuilder } from "@stellar/stellar-sdk";
import type { DatabaseQueries } from "../db/queries.js";
import { StellarTestnetProvider } from "../providers/stellar.js";
import { computeWalletSpendable, formatStroopsToStellarAmount, parseNonNegativeXlmToStroops } from "./stellarFinanceEngine.js";
import { encryptWalletSecret, decryptWalletSecret, isEncryptedWalletSecret } from "./secretVault.js";

export class WalletNotice extends Error {}
function localKey() {
  const folder = join(homedir(), ".payeven");
  const file = join(folder, "bob-testnet.key");
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  try { writeFileSync(file, randomBytes(32), { flag: "wx", mode: 0o600 }); }
  catch (e) { if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e; }
  const key = readFileSync(file);
  if (key.length !== 32) throw new Error("Bad local wallet configuration");
  return key;
}

export function parseTurbo(text: string) {
  const match = /^send[ \t]+(\d{1,12}(?:\.\d{1,7})?)[ \t]+xlm[ \t]+to[ \t]+(?:this[ \t]+address[ \t]*:?[ \t]+)?(G[A-Z2-7]{55})\.?$/i.exec(text.trim());
  if (!match || !StrKey.isValidEd25519PublicKey(match[2])) {
    throw new WalletNotice("Use Send 10 XLM to followed by one full Stellar G address. Nothing sent.");
  }
  const value = parseNonNegativeXlmToStroops(match[1]);
  if (value <= 0n) throw new WalletNotice("Enter a positive XLM amount.");
  return { value, amount: formatStroopsToStellarAmount(value), destination: match[2] };
}

type Chain = Pick<StellarTestnetProvider, "getTestnetAccountSnapshot" | "getConfirmedTransactionOperations" | "submitSignedTransactionXdr">;
type Payment = {destination:string; amount:string; tx_hash:string; status:string; created_at:string};
type Wallet = {address:string; encrypted_seed:string; enabled_session:string|null; revision:string};

export class BobTestWallet {
  constructor(private db: DatabaseQueries, private chain: Chain = new StellarTestnetProvider(), private key = localKey) {}
  private async read(id:string) {
    return await this.db.prepare("SELECT * FROM bob_test_wallets WHERE vault_id=?").get(id) as Wallet | undefined;
  }
  async create(id:string) {
    const pair = Keypair.random();
    const encrypted = encryptWalletSecret(pair.secret(), "bob:testnet:"+id, this.key());
    await this.db.prepare("INSERT INTO bob_test_wallets(vault_id,address,encrypted_seed,revision) VALUES (?,?,?,?) ON CONFLICT(vault_id) DO NOTHING")
      .run(id,pair.publicKey(),encrypted,randomUUID());
  }
  async mode(id:string,session:string|null,version:string) {
    if (session) {
      const wallet = await this.read(id);
      if (!wallet || wallet.revision !== version) throw new WalletNotice("Refresh your PayEven wallet first.");
      this.signer(id,wallet);
    }
    const result = await this.db.prepare("UPDATE bob_test_wallets SET enabled_session=?,revision=? WHERE vault_id=?"+(session?" AND revision=?":""))
      .run(session,randomUUID(),id,...(session ? [version] : []));
    if (!result.changes) throw new WalletNotice("Wallet changed. Refresh and try again.");
  }
  private signer(id:string,w:Wallet) {
    if (!isEncryptedWalletSecret(w.encrypted_seed)) throw new Error("Invalid wallet storage");
    const pair = Keypair.fromSecret(decryptWalletSecret(w.encrypted_seed,"bob:testnet:"+id,this.key())!);
    if (pair.publicKey() !== w.address) throw new Error("Wallet mismatch");
    return pair;
  }
  private async reconcile(id:string,address:string,p:Payment) {
    const tx = await this.chain.getConfirmedTransactionOperations(p.tx_hash);
    if (!tx || tx.hash !== p.tx_hash || tx.sourceAccount !== address) return;
    const op = tx.operations[0];
    // The saved hash commits to the exact server-built Testnet swap or trustline.
    // Horizon's payment-only operation list omits both operation types.
    const special = ["Swap XLM to USDC","Swap USDC to XLM","Add USDC trustline"].includes(p.destination);
    if (special && !(tx.ledger>0)) return;
    if (!special && tx.successful && !(tx.operations.length === 1 && op.type === "payment" && op.from === address &&
        op.to === p.destination && op.assetType === "native" && op.amountStroops === parseNonNegativeXlmToStroops(p.amount))) return;
    const status = tx.successful ? "confirmed" : "failed";
    await this.db.prepare("UPDATE bob_test_payments SET status=? WHERE vault_id=? AND tx_hash=?").run(status,id,p.tx_hash);
    p.status = status;
  }
  async info(id:string,session:string) {
    const w = await this.read(id);
    if (!w) return {address:null, turbo:false, history:[]};
    const history = await this.db.prepare("SELECT destination,amount,tx_hash,status,created_at FROM bob_test_payments WHERE vault_id=? ORDER BY created_at DESC LIMIT 20").all(id) as Payment[];
    const pending = history.find(p=>p.status==="pending");
    if (pending) await this.reconcile(id,w.address,pending).catch(()=>{});
    const account = await this.chain.getTestnetAccountSnapshot(w.address).catch(()=>undefined);
    const funds = account ? computeWalletSpendable(account) : null;
    return {address:w.address, revision:w.revision, turbo:w.enabled_session===session, history,
      balance:funds?.totalXlm, reserve:funds?.reserveXlm, assets:account?.assets ?? [], spendable:funds?.spendableXlm, inactive:account===null};
  }
  private async prepare(id:string, session:string, revision:string, text:string, manual:boolean) {
    const {destination,value,amount} = parseTurbo(text);
    const w = await this.read(id);
    if (!w || (w.enabled_session===session) === manual || w.revision!==revision)
      throw new WalletNotice("Payment mode changed. Refresh before sending.");
    if (destination===w.address) throw new WalletNotice("Choose an address other than your PayEven wallet.");
    const [source,target] = await Promise.all([this.chain.getTestnetAccountSnapshot(w.address),this.chain.getTestnetAccountSnapshot(destination)]);
    if (!source?.sequence || !target) throw new WalletNotice("Both accounts must be funded on Stellar Testnet.");
    // Horizon p90 includes resource-heavy contract transactions. It is a bid hint,
    // not the required inclusion fee for our single classic payment operation.
    const base = source.baseFeeStroops ?? 100n;
    const limit = 10000n;
    if (base > limit || base < 100n)
      throw new WalletNotice("The Testnet base fee is outside the wallet limit. Nothing sent.");
    const estimate = source.maxFeeStroops ?? base;
    const fee = estimate > limit ? limit : estimate < base ? base : estimate;
    const funds = computeWalletSpendable(source);
    if (value+fee > BigInt(funds.spendableStroops))
      throw new WalletNotice("Your PayEven wallet has "+funds.spendableXlm+" XLM spendable. Allow up to "+formatStroopsToStellarAmount(fee)+" XLM for fees. Nothing sent.");
    return {w,fee,amount,destination,source};
  }

  async preview(id:string,session:string,revision:string,text:string) {
    const {w,fee,amount,destination}=await this.prepare(id,session,revision,text,true);
    return {address:w.address,amount,destination,maxFee:formatStroopsToStellarAmount(fee)};
  }

  async send(id:string, session:string, revision:string, requestId:string, text:string, stillUnlocked:()=>Promise<boolean>, reviewedFee?:string) {
    const manual = reviewedFee !== undefined;
    const {w,fee,amount,destination,source}=await this.prepare(id,session,revision,text,manual);
    if (manual && fee > parseNonNegativeXlmToStroops(reviewedFee))
      throw new WalletNotice("The fee increased. Review the transfer again.");
    const tx = new TransactionBuilder(new Account(w.address,source.sequence),{fee:String(fee),networkPassphrase:Networks.TESTNET})
      .addOperation(Operation.payment({destination,asset:Asset.native(),amount})).setTimeout(60).build();
    return this.execute(id,w,revision,requestId,tx,amount,destination,stillUnlocked);
  }

  async exchange(id:string,session:string,revision:string,requestId:string,input:SwapInput|null,stillUnlocked:()=>Promise<boolean>,minimum?:string){
    const w=await this.read(id);
    if(!w || w.revision!==revision || (input && (w.enabled_session===session)!==(minimum===undefined)))
      throw new WalletNotice("Mode changed. Reopen the wallet and try again.");
    const source=await this.chain.getTestnetAccountSnapshot(w.address);
    if(!source?.sequence)throw new WalletNotice("Fund your PayEven Testnet wallet first.");
    const available=BigInt(computeWalletSpendable(source).spendableStroops);
    const line=source.assets?.some(a=>a.code==="USDC" && a.issuer===issuer);
    if(!input){
      if(line)throw new WalletNotice("USDC is already enabled.");
      if(available<(source.baseReserveStroops??5000000n)+10000n)throw new WalletNotice("Insufficient XLM for the trustline reserve and fee.");
      const tx=new TransactionBuilder(new Account(w.address,source.sequence),{fee:"10000",networkPassphrase:Networks.TESTNET})
        .addOperation(Operation.changeTrust({asset:new Asset("USDC",issuer)})).setTimeout(60).build();
      return this.execute(id,w,revision,requestId,tx,"0","Add USDC trustline",stillUnlocked);
    }
    if(!line)throw new WalletNotice("Enable Testnet USDC in your PayEven wallet first.");
    const q=await quoteSwap(w.address,input,available).catch(e=>{throw new WalletNotice(e instanceof Error?e.message:"Quote unavailable.");});
    if(minimum!==undefined && units(q.minimum)<units(minimum))throw new WalletNotice("Rate changed. Review a fresh quote.");
    const tx=new Transaction(q.xdr,Networks.TESTNET);
    if(tx.source!==w.address || tx.sequence!==(BigInt(source.sequence)+1n).toString() || Date.now()>=q.expires*1000)
      throw new WalletNotice("Wallet or quote changed. Request a fresh quote.");
    return this.execute(id,w,revision,requestId,tx,formatStroopsToStellarAmount(units(input.amount)),
      input.from==="XLM"?"Swap XLM to USDC":"Swap USDC to XLM",stillUnlocked);
  }

  private async execute(id:string,w:Wallet,revision:string,requestId:string,tx:Transaction,amount:string,destination:string,stillUnlocked:()=>Promise<boolean>){
    const hash = tx.hash().toString("hex");
    const p:Payment = {destination,amount,tx_hash:hash,status:"pending",created_at:new Date().toISOString()};
    const signer = this.signer(id,w);
    if (!await stillUnlocked()) throw new WalletNotice("Unlock your account first.");
    // Reserve the exact transaction before broadcasting. Never resubmit on an ambiguous response.
    await this.db.transaction(async()=>{
      await this.db.lockRow("vaults",id);
      const current = await this.read(id);
      if (!current || current.enabled_session!==w.enabled_session || current.revision!==revision) throw new WalletNotice("Payment stopped because the mode changed.");
      const duplicate = await this.db.prepare("SELECT 1 FROM bob_test_payments WHERE vault_id=? AND (request_id=? OR status='pending' OR (destination=? AND amount=? AND created_at>=?))")
        .get(id,requestId,destination,amount,new Date(Date.now()-60000).toISOString());
      if (duplicate) throw new WalletNotice("A payment is pending or was recently requested. Check PayEven wallet history before retrying.");
      await this.db.prepare("INSERT INTO bob_test_payments(vault_id,request_id,destination,amount,tx_hash,status,created_at) VALUES (?,?,?,?,?,?,?)")
        .run(id,requestId,destination,amount,hash,p.status,p.created_at);
    });
    try {
      tx.sign(signer);
      await this.chain.submitSignedTransactionXdr(tx.toXDR());
    } catch (e) {
      const code = (e as {response?:{data?:{extras?:{result_codes?:{transaction?:string}}}}})?.response?.data?.extras?.result_codes?.transaction;
      if(code==="tx_failed"){
        await this.db.prepare("UPDATE bob_test_payments SET status='failed' WHERE vault_id=? AND tx_hash=? AND status='pending'").run(id,hash);
        return {...p,status:"failed"};
      }
      if (code === "tx_insufficient_fee" || code === "tx_insufficient_balance") {
        await this.db.prepare("UPDATE bob_test_payments SET status='failed' WHERE vault_id=? AND tx_hash=? AND status='pending'").run(id,hash);
        throw new WalletNotice(code==="tx_insufficient_fee" ? "Testnet is busy. The network declined the fee bid. Try later." : "The network declined the transfer for insufficient funds.");
      }
      // An unknown submission result must be checked by hash, never resubmitted.
    }
    await this.reconcile(id,w.address,p).catch(()=>{});
    return p;
  }
}
