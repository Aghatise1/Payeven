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
  if (process.env.NODE_ENV === "production") throw new Error("Local wallet keys are disabled in production.");
  const folder = join(homedir(), ".payeven");
  const file = join(folder, "bob-testnet.key");
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  try { writeFileSync(file, randomBytes(32), { flag: "wx", mode: 0o600 }); }
  catch (e) { if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e; }
  const key = readFileSync(file);
  if (key.length !== 32) throw new Error("Bad local wallet configuration");
  return key;
}

// Resolve once when the API router is built. Never generate a replacement key on a host.
export function configuredTestWallet(db: DatabaseQueries, env: NodeJS.ProcessEnv = process.env) {
  const horizon = env.STELLAR_HORIZON_URL || "https://horizon-testnet.stellar.org";
  if (horizon.replace(/\/$/, "") !== "https://horizon-testnet.stellar.org") return null;
  const hosted = env.PAYEVEN_HOSTED_TESTNET_WALLET;
  if (hosted === undefined && env.NODE_ENV !== "production") return new BobTestWallet(db);
  if (hosted !== "true" || db.engine !== "postgres") return null;
  const hex = env.PAYEVEN_TESTNET_WALLET_KEY;
  if (!hex || !/^[a-f0-9]{64}$/i.test(hex) || /^(..)(?:\1)+$/.test(hex.toLowerCase())) return null;
  if (hex.toLowerCase() === env.PAYEVEN_WALLET_ENCRYPTION_KEY?.trim().toLowerCase()) return null;
  const key = Buffer.from(hex, "hex");
  return new BobTestWallet(db, undefined, () => key);
}

export interface ParsedBobRecipient {
  destination: string;
  value: bigint;
  amount: string;
}

export interface ParsedBobTransfer {
  asset: "XLM" | "USDC";
  value: bigint;
  amount: string;
  totalValue: bigint;
  totalAmount: string;
  destination: string;
  destinations: string[];
  recipients: ParsedBobRecipient[];
}

export function parseTurbo(text: string): ParsedBobTransfer {
  const cleaned = text.trim();
  if (/^(?:do\s+not|don't|dont|never|stop)\b/i.test(cleaned)) {
    throw new WalletNotice("Understood — nothing sent.");
  }

  // Pattern A: Unequal multi-address transfer:
  // "Send 5 XLM to G..., 12 XLM to G..., and 20 XLM to G..."
  // "Pay 10 USDC to G... and 15 USDC to G..."
  const lead = /^(?:send|pay|transfer)[ \t]+([\s\S]+)$/i.exec(cleaned);
  if (!lead) {
    throw new WalletNotice("Use Send 10 XLM to <G...> (or Send 10 XLM each to multiple G addresses, or Send 5 XLM to <G...>, 15 XLM to <G...>). Nothing sent.");
  }

  const body = lead[1].trim().replace(/[.]+$/g, "");
  // A sign or decimal is part of an amount, never a list marker.
  const unequalClauses = body.split(/\s*(?:[,;]\s*(?:and\s+)?|\band\b|&|\n)\s*/i);
  const clauseRe = /^(?:(?:send|pay|transfer)[ \t]+)?(\d{1,12}(?:\.\d{1,7})?)[ \t]+(xlm|usdc)[ \t]+to[ \t]+(?:this[ \t]+address[ \t]*:?[ \t]+)?(G[A-Z2-7]{55})$/i;
  if (unequalClauses.length >= 2 && unequalClauses.every((c) => clauseRe.test(c))) {
    if (unequalClauses.length > 20) {
      throw new WalletNotice("Provide at most 20 Stellar G addresses per batch. Nothing sent.");
    }
    const seen = new Set<string>();
    const recipients: ParsedBobRecipient[] = [];
    let asset: "XLM" | "USDC" | null = null;
    let totalValue = 0n;

    for (const clause of unequalClauses) {
      const m = clauseRe.exec(clause)!;
      const itemAsset = m[2].toUpperCase() as "XLM" | "USDC";
      if (asset && asset !== itemAsset) {
        throw new WalletNotice("Use one asset per batch (all XLM or all USDC). Nothing sent.");
      }
      asset = itemAsset;
      const dest = m[3];
      if (!StrKey.isValidEd25519PublicKey(dest)) {
        throw new WalletNotice("Every recipient must be a valid 56-character Stellar G address. Nothing sent.");
      }
      if (seen.has(dest)) {
        throw new WalletNotice("Duplicate recipient address detected (" + dest.slice(0, 6) + "…" + dest.slice(-4) + "). Remove duplicates before sending.");
      }
      const value = parseNonNegativeXlmToStroops(m[1]);
      if (value <= 0n) throw new WalletNotice("Enter a positive amount for every recipient.");
      seen.add(dest);
      totalValue += value;
      recipients.push({ destination: dest, value, amount: formatStroopsToStellarAmount(value) });
    }

    const finalAsset = asset!;
    const encodedDestination = recipients.map((r) => `${r.destination}:${r.amount}`).join(",") + (finalAsset === "USDC" ? "|USDC" : "");
    return {
      asset: finalAsset,
      value: recipients[0].value,
      amount: recipients[0].amount,
      totalValue,
      totalAmount: formatStroopsToStellarAmount(totalValue),
      destination: encodedDestination,
      destinations: recipients.map((r) => r.destination),
      recipients,
    };
  }

  // Pattern B: Single-address or equal multi-address transfer (XLM or USDC)
  const header = /^(?:send|pay|transfer)[ \t]+(\d{1,12}(?:\.\d{1,7})?)[ \t]+(xlm|usdc)(?:[ \t]+each)?[ \t]+to(?:[ \t]+(?:each[ \t]+of[ \t]+)?)?(?:(?:this|these|the)[ \t]+(?:addresses|address|wallets|wallet)[ \t]*:?[ \t]*)?([\s\S]+)$/i.exec(
    cleaned
  );
  if (!header) {
    throw new WalletNotice("Use Send 10 XLM to <G...> (or Send 10 XLM each to multiple G addresses, or Send 5 XLM to <G...>, 15 XLM to <G...>). Nothing sent.");
  }
  const value = parseNonNegativeXlmToStroops(header[1]);
  if (value <= 0n) throw new WalletNotice("Enter a positive amount.");
  const asset = header[2].toUpperCase() as "XLM" | "USDC";

  const list = header[3].trim().replace(/\.$/, "");
  const selection = /^(?:the\s+)?first\s+(one|two|three|four|[1-9]\d?)\s+(?:of\s+)?(?:these\s+)?(?:addresses|wallets)\s*:\s*/i.exec(list);
  const words: Record<string,number> = {one:1,two:2,three:3,four:4};
  const count = selection && (words[selection[1].toLowerCase()] ?? Number(selection[1]));
  const rawTokens = list.slice(selection?.[0].length ?? 0)
    .split(/\s*(?:[,;]\s*(?:and\s+)?|\band\b|&)\s*|\s+/i);
  if (count && count > rawTokens.length)
    throw new WalletNotice("Missing recipient addresses. Nothing sent.");
  if (rawTokens.length > 1 && !/\beach\b/i.test(cleaned))
    throw new WalletNotice("Specify the amount per wallet, for example Send 10 XLM each to followed by the addresses. Nothing sent.");

  if (rawTokens.length === 0 || rawTokens.length > 20) {
    throw new WalletNotice("Provide between 1 and 20 full Stellar G addresses. Nothing sent.");
  }

  const seen = new Set<string>();
  const recipients: ParsedBobRecipient[] = [];
  const amtStr = formatStroopsToStellarAmount(value);
  for (const token of rawTokens) {
    if (!/^G[A-Z2-7]{55}$/.test(token) || !StrKey.isValidEd25519PublicKey(token)) {
      throw new WalletNotice("Every recipient must be a valid 56-character Stellar G address (no extra words). Nothing sent.");
    }
    if (seen.has(token)) {
      throw new WalletNotice("Duplicate recipient address detected (" + token.slice(0, 6) + "…" + token.slice(-4) + "). Remove duplicates before sending.");
    }
    seen.add(token);
    recipients.push({ destination: token, value, amount: amtStr });
  }

  if (count) recipients.splice(count);
  const totalValue = value * BigInt(recipients.length);
  const destinations = recipients.map((r) => r.destination);
  const baseDest = destinations.join(",");
  return {
    asset,
    value,
    amount: amtStr,
    totalValue,
    totalAmount: formatStroopsToStellarAmount(totalValue),
    destination: asset === "USDC" ? `${baseDest}|USDC` : baseDest,
    destinations,
    recipients,
  };
}

type Chain = Pick<StellarTestnetProvider, "getTestnetAccountSnapshot" | "getConfirmedTransactionOperations" | "submitSignedTransactionXdr">;
type Payment = {destination:string; amount:string; tx_hash:string; status:string; created_at:string};
type Wallet = {address:string; encrypted_seed:string; enabled_session:string|null; revision:string};

export class BobTestWallet {
  constructor(private db: DatabaseQueries, private chain: Chain = new StellarTestnetProvider(), private key = localKey) {}
  private async read(id:string) {
    return await this.db.prepare("SELECT * FROM bob_test_wallets WHERE vault_id=?").get(id) as Wallet | undefined;
  }
  async verifyStoredKeys() {
    const rows = await this.db.prepare("SELECT vault_id, address, encrypted_seed FROM bob_test_wallets").all();
    for (const row of rows) {
      try {
        this.signer(String(row.vault_id), row as Pick<Wallet,"encrypted_seed"|"address">);
      } catch {
        throw new Error("Hosted Testnet wallet key does not match stored wallets. Restore the original server secret.");
      }
    }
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
    await this.db.prepare("UPDATE bob_project_jobs SET state='cancelled',reason='Turbo mode changed.' WHERE vault_id=? AND state='scheduled' AND revision<>(SELECT revision FROM bob_test_wallets WHERE vault_id=?)").run(id,id);
  }
  private signer(id:string,w:Pick<Wallet,"encrypted_seed"|"address">) {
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
    if (!special && tx.successful) {
      const isUsdc = p.destination.endsWith("|USDC");
      const rawDestPart = isUsdc ? p.destination.slice(0, -5) : p.destination;
      const parts = rawDestPart.split(",").map((d) => d.trim()).filter(Boolean);
      const totalStroops = parseNonNegativeXlmToStroops(p.amount);
      if (parts.length === 0 || tx.operations.length !== parts.length) return;
      const hasPerRecipient = parts.every((part) => part.includes(":"));
      const expectedItems = hasPerRecipient
        ? parts.map((part) => {
            const [dest, amt] = part.split(":");
            return { dest, stroops: parseNonNegativeXlmToStroops(amt) };
          })
        : (() => {
            const per = totalStroops / BigInt(parts.length);
            if (per * BigInt(parts.length) !== totalStroops) return [];
            return parts.map((dest) => ({ dest, stroops: per }));
          })();
      if (expectedItems.length !== parts.length) return;

      const used = new Set<string>();
      for (const item of expectedItems) {
        const match = tx.operations.find(
          (op) =>
            !used.has(op.id) &&
            op.from === address &&
            op.to === item.dest &&
            op.amountStroops === item.stroops &&
            (isUsdc
              ? op.type === "payment" &&
                op.assetType !== "native" &&
                op.assetCode === "USDC" &&
                op.assetIssuer === issuer
              : (op.type === "payment" || op.type === "create_account") && op.assetType === "native")
        );
        if (!match) return;
        used.add(match.id);
      }
    }
    const status = tx.successful ? "confirmed" : "failed";
    await this.db.prepare("UPDATE bob_test_payments SET status=? WHERE vault_id=? AND tx_hash=?").run(status,id,p.tx_hash);
    p.status = status;
  }
  async reconcileRequest(id:string, requestId:string) {
    const record = await this.db.prepare("SELECT * FROM bob_test_payments WHERE vault_id=? AND request_id=?").get(id,requestId) as Payment | undefined;
    const wallet = await this.read(id);
    if (record?.status==="pending" && wallet) await this.reconcile(id,wallet.address,record);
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
    const parsed = parseTurbo(text);
    const {asset,destination,destinations,recipients,amount,totalValue,totalAmount} = parsed;
    const w = await this.read(id);
    if (!w || (w.enabled_session===session) === manual || w.revision!==revision)
      throw new WalletNotice("Payment mode changed. Refresh before sending.");
    if (destinations.includes(w.address)) throw new WalletNotice("Choose addresses other than your PayEven wallet.");
    const [source, ...targets] = await Promise.all([
      this.chain.getTestnetAccountSnapshot(w.address),
      ...destinations.map((dest) => this.chain.getTestnetAccountSnapshot(dest)),
    ]);
    if (!source?.sequence) throw new WalletNotice("Fund your PayEven wallet on Stellar Testnet first.");

    const createFlags = targets.map((t, idx) => {
      if (asset === "USDC") {
        if (!t) {
          throw new WalletNotice(
            `Destination ${destinations[idx].slice(0, 6)}…${destinations[idx].slice(-4)} is not funded on Stellar Testnet and cannot receive USDC yet.`
          );
        }
        const hasUsdc = t.assets?.some((a) => a.code === "USDC" && a.issuer === issuer);
        if (!hasUsdc) {
          throw new WalletNotice(
            `Destination ${destinations[idx].slice(0, 6)}…${destinations[idx].slice(-4)} has not enabled Testnet USDC trustline yet.`
          );
        }
        return false;
      }
      if (t) return false;
      if (recipients[idx].value < 10_000_000n) {
        throw new WalletNotice(
          `Destination ${destinations[idx].slice(0, 6)}…${destinations[idx].slice(-4)} is not yet active on Stellar Testnet and requires at least 1 XLM to create.`
        );
      }
      return true;
    });

    const base = source.baseFeeStroops ?? 100n;
    const limit = 10000n;
    if (base > limit || base < 100n)
      throw new WalletNotice("The Testnet base fee is outside the wallet limit. Nothing sent.");
    const estimate = source.maxFeeStroops ?? base;
    const perOpFee = estimate > limit ? limit : estimate < base ? base : estimate;
    const totalFee = perOpFee * BigInt(destinations.length);
    const funds = computeWalletSpendable(source);

    if (asset === "USDC") {
      const senderUsdc = source.assets?.find((a) => a.code === "USDC" && a.issuer === issuer);
      if (!senderUsdc) throw new WalletNotice("Enable Testnet USDC in your PayEven wallet first.");
      const senderUsdcStroops = parseNonNegativeXlmToStroops(senderUsdc.balance);
      if (totalValue > senderUsdcStroops) {
        throw new WalletNotice(`Your PayEven wallet has ${senderUsdc.balance} USDC available. Need ${totalAmount} USDC. Nothing sent.`);
      }
      if (totalFee > BigInt(funds.spendableStroops)) {
        throw new WalletNotice("Your PayEven wallet has insufficient XLM for the network fee (" + formatStroopsToStellarAmount(totalFee) + " XLM). Nothing sent.");
      }
    } else if (totalValue + totalFee > BigInt(funds.spendableStroops)) {
      throw new WalletNotice("Your PayEven wallet has "+funds.spendableXlm+" XLM spendable. Need "+totalAmount+" XLM plus up to "+formatStroopsToStellarAmount(totalFee)+" XLM for fees. Nothing sent.");
    }
    return {w,asset,perOpFee,fee:totalFee,amount,totalAmount,destination,destinations,recipients,createFlags,source};
  }

  async preview(id:string,session:string,revision:string,text:string) {
    const {w,asset,fee,amount,totalAmount,destination,destinations,recipients}=await this.prepare(id,session,revision,text,true);
    return {
      address:w.address,
      asset,
      amount:totalAmount,
      perRecipientAmount:amount,
      totalAmount,
      destination,
      destinations,
      recipients: recipients.map((r) => ({ destination: r.destination, amount: r.amount })),
      maxFee:formatStroopsToStellarAmount(fee),
    };
  }

  async send(id:string, session:string, revision:string, requestId:string, text:string, stillUnlocked:()=>Promise<boolean>, reviewedFee?:string) {
    const manual = reviewedFee !== undefined;
    const {w,asset,perOpFee,fee,totalAmount,destination,recipients,createFlags,source}=await this.prepare(id,session,revision,text,manual);
    if (manual && fee > parseNonNegativeXlmToStroops(reviewedFee))
      throw new WalletNotice("The fee increased. Review the transfer again.");
    const stellarAsset = asset === "USDC" ? new Asset("USDC", issuer) : Asset.native();
    const builder = new TransactionBuilder(new Account(w.address,source.sequence),{fee:String(perOpFee),networkPassphrase:Networks.TESTNET});
    for (let i = 0; i < recipients.length; i++) {
      if (createFlags[i]) {
        builder.addOperation(Operation.createAccount({destination:recipients[i].destination,startingBalance:recipients[i].amount}));
      } else {
        builder.addOperation(Operation.payment({destination:recipients[i].destination,asset:stellarAsset,amount:recipients[i].amount}));
      }
    }
    const tx = builder.setTimeout(60).build();
    return this.execute(id,w,revision,requestId,tx,totalAmount,destination,stillUnlocked);
  }

  async exchange(id:string,session:string,revision:string,requestId:string,input:SwapInput|null,stillUnlocked:()=>Promise<boolean>,minimum?:string,manual=false){
    const w=await this.read(id);
    if(!w || w.revision!==revision || (input && (w.enabled_session===session)===manual))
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
      const job=await this.db.prepare("SELECT state,auth_hash FROM bob_project_jobs WHERE vault_id=? AND id=?").get(id,requestId);
      if(job && (job.state!=="processing" || !await this.db.prepare("SELECT 1 FROM sessions WHERE token=? AND expires_at>?").get(String(job.auth_hash),new Date().toISOString())))
        throw new WalletNotice("The scheduled payout is no longer authorised.");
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
