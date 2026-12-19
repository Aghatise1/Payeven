import crypto from "node:crypto";
import {
  Account, Address, Asset, BASE_FEE, Contract, Keypair, Networks, Operation, StrKey,
  Transaction, TransactionBuilder, hash, nativeToScVal, rpc, scValToNative, xdr,
} from "@stellar/stellar-sdk";
import type {
  StellarAllowanceConfirmation, StellarAllowanceRequest, StellarAllowanceState,
  StellarAllowanceTerms, StellarPreparedAllowance,
} from "@payfair/shared";

const TESTNET = Networks.TESTNET;
export const NATIVE_ASSET = Asset.native().contractId(TESTNET);
const SCALE = 10_000_000n;
const I128_MAX = (1n << 127n) - 1n;
const INTENT_LIFETIME = 120;
const MAX_INTENTS = 512;

export function xlmUnits(value: string): bigint {
  if (!/^\d{1,31}(?:\.\d{1,7})?$/.test(value)) throw new Error("Enter an XLM amount with up to seven decimal places.");
  const [whole, fraction = ""] = value.split(".");
  const n = BigInt(whole) * SCALE + BigInt(fraction.padEnd(7, "0"));
  if (n <= 0n || n > I128_MAX) throw new Error("Amount is outside the supported range.");
  return n;
}

export function formatXlmUnits(n: bigint): string {
  if (n < 0n) throw new Error("Invalid token balance.");
  const fractional = (n % SCALE).toString().padStart(7, "0").replace(/0+$/, "");
  return (n / SCALE).toString() + (fractional ? "." + fractional : "");
}

export function validAccount(value: string): string {
  if (!StrKey.isValidEd25519PublicKey(value)) throw new Error("Enter a valid Stellar account address (G…).");
  return value;
}

export function validContract(value: string): string {
  if (!StrKey.isValidContract(value)) throw new Error("Enter a valid Stellar contract address (C…).");
  return value;
}

function timeValue(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("Invalid payment time.");
  return value;
}

export function validateAllowanceTerms(terms: StellarAllowanceTerms, now: number): StellarAllowanceTerms {
  validAccount(terms.owner); validAccount(terms.agent); validAccount(terms.recipient);
  if (xlmUnits(terms.totalBudget) < xlmUnits(terms.paymentAmount)) throw new Error("Budget must cover at least one payment.");
  timeValue(terms.firstDue); timeValue(terms.intervalSeconds); timeValue(terms.expiresAt);
  if (terms.firstDue < now + 120) throw new Error("Choose a first payment at least two minutes from now.");
  if (terms.intervalSeconds < 1 || terms.expiresAt <= terms.firstDue) throw new Error("Choose a positive interval and an expiry after the first payment.");
  return terms;
}

export function contractIdFor(owner: string, salt: Buffer): string {
  const preimage = xdr.ContractIdPreimage.contractIdPreimageFromAddress(
    new xdr.ContractIdPreimageFromAddress({ address: Address.fromString(validAccount(owner)).toScAddress(), salt }),
  );
  const id = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({ networkId: hash(Buffer.from(TESTNET)), contractIdPreimage: preimage }),
  );
  return StrKey.encodeContract(hash(id.toXDR()));
}

const u64 = (value: number | string) => nativeToScVal(BigInt(value), { type: "u64" });
const units = (value: string) => nativeToScVal(xlmUnits(value), { type: "i128" });

export function constructorTerms(terms: StellarAllowanceTerms): xdr.ScVal {
  const fields: Record<string, xdr.ScVal> = {
    owner: Address.fromString(terms.owner).toScVal(),
    agent: Address.fromString(terms.agent).toScVal(),
    asset: Address.fromString(NATIVE_ASSET).toScVal(),
    recipient: Address.fromString(terms.recipient).toScVal(),
    payment_amount: units(terms.paymentAmount),
    total_budget: units(terms.totalBudget),
    first_due: u64(terms.firstDue),
    interval_seconds: u64(terms.intervalSeconds),
    expires_at: u64(terms.expiresAt),
  };
  return xdr.ScVal.scvMap(Object.keys(fields).sort().map(key =>
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val: fields[key] })
  ));
}

export function allowanceOperation(request: StellarAllowanceRequest, wasmHash: string, now: number,
  state?: StellarAllowanceState, salt = crypto.randomBytes(32)) {
  if (request.action === "create") {
    const terms = validateAllowanceTerms(request.terms, now);
    return {
      signer: terms.owner,
      contractId: contractIdFor(terms.owner, salt),
      operation: Operation.createCustomContract({
        address: Address.fromString(terms.owner), wasmHash: Buffer.from(wasmHash, "hex"),
        salt, constructorArgs: [constructorTerms(terms)],
      }),
    };
  }
  const signer = validAccount(request.signer);
  const contractId = validContract(request.contractId);
  if (!state || state.contractId !== contractId) throw new Error("Load the verified allowance first.");
  if (signer !== (request.action === "pay" ? state.agent : state.owner)) {
    throw new Error(request.action === "pay" ? "Connect the authorised agent wallet." : "Connect the allowance owner's wallet.");
  }
  let args: xdr.ScVal[] = [];
  const active = !state.revoked && now < state.expiresAt;
  if (request.action === "fund") {
    if (!active) throw new Error("The allowance is inactive.");
    const remaining = xlmUnits(state.totalBudget) - (state.spent === "0" ? 0n : xlmUnits(state.spent));
    const balance = state.balance === "0" ? 0n : xlmUnits(state.balance);
    if (xlmUnits(request.amount) > remaining - balance) throw new Error("Funding exceeds the remaining allowance budget.");
    args = [units(request.amount)];
  } else if (request.action === "withdraw") {
    if (active) throw new Error("Revoke this allowance before withdrawing.");
    if (state.balance === "0" || xlmUnits(request.amount) > xlmUnits(state.balance)) throw new Error("Withdrawal exceeds the remaining balance.");
    args = [units(request.amount)];
  } else if (request.action === "pay") {
    if (!active || now < state.nextDue) throw new Error("The allowance is inactive or the next payment is not due.");
    const remaining = xlmUnits(state.totalBudget) - (state.spent === "0" ? 0n : xlmUnits(state.spent));
    if (state.balance === "0" || xlmUnits(state.paymentAmount) > remaining || xlmUnits(state.paymentAmount) > xlmUnits(state.balance)) {
      throw new Error("The allowance has insufficient budget or funds.");
    }
    args = [u64(state.nextSequence)];
  } else if (request.action === "revoke" && state.revoked) {
    throw new Error("The allowance is already revoked.");
  }
  return { signer, contractId, operation: new Contract(contractId).call(request.action, ...args) };
}

type AllowanceRpc = Pick<rpc.Server, "getNetwork" | "getContractData" | "getAccount" | "simulateTransaction" | "prepareTransaction" | "sendTransaction" | "getTransaction">;

interface Intent {
  vaultId: string;
  prepared: StellarPreparedAllowance;
}

export function verifySignedAllowance(prepared: StellarPreparedAllowance, signedXdr: string): Transaction {
  const signed = TransactionBuilder.fromXDR(signedXdr, TESTNET);
  if (!(signed instanceof Transaction) || signed.source !== prepared.signer ||
      signed.hash().toString("hex") !== prepared.hash ||
      !signed.signatures.some(sig => Keypair.fromPublicKey(prepared.signer).verify(signed.hash(), sig.signature()))) {
    throw new Error("The signed transaction does not match the reviewed Stellar transaction.");
  }
  return signed;
}

function nativeAddress(value: unknown): string {
  return typeof value === "string" ? value : String(value);
}

export function decodeAllowance(
  contractId: string, instance: xdr.ScContractInstance, expectedWasmHash: string, balance: bigint,
): StellarAllowanceState {
  const executable = instance.executable();
  if (executable.switch().name !== "contractExecutableWasm" ||
      executable.wasmHash().toString("hex") !== expectedWasmHash) throw new Error("This is not a configured PayEven allowance contract.");
  const entry = instance.storage()?.find(item => {
    const key = scValToNative(item.key());
    return Array.isArray(key) && key.length === 1 && key[0] === "Allowance";
  });
  if (!entry) throw new Error("Allowance state is unavailable.");
  const value = scValToNative(entry.val());
  const terms = value.terms;
  if (nativeAddress(terms.asset) !== NATIVE_ASSET) throw new Error("Only native Stellar Testnet XLM allowances are supported.");
  return {
    contractId, owner: validAccount(nativeAddress(terms.owner)), agent: validAccount(nativeAddress(terms.agent)),
    recipient: validAccount(nativeAddress(terms.recipient)), paymentAmount: formatXlmUnits(BigInt(terms.payment_amount)),
    totalBudget: formatXlmUnits(BigInt(terms.total_budget)), spent: formatXlmUnits(BigInt(value.spent)),
    balance: formatXlmUnits(balance), firstDue: timeValue(Number(terms.first_due)),
    nextDue: timeValue(Number(value.next_due)), intervalSeconds: timeValue(Number(terms.interval_seconds)),
    expiresAt: timeValue(Number(terms.expires_at)), nextSequence: String(value.next_sequence), revoked: Boolean(value.revoked),
  };
}

export class StellarAllowanceService {
  private readonly intents = new Map<string, Intent>();
  constructor(private readonly serverFactory: () => AllowanceRpc = () => new rpc.Server(
    process.env.STELLAR_ALLOWANCE_RPC_URL || "https://soroban-testnet.stellar.org", { timeout: 15_000 },
  )) {}

  get wasmHash(): string | null {
    const value = process.env.STELLAR_ALLOWANCE_WASM_HASH?.trim().toLowerCase();
    return value && /^[a-f0-9]{64}$/.test(value) ? value : null;
  }

  configuration() { return { configured: Boolean(this.wasmHash), network: "Stellar Testnet", asset: "XLM" }; }

  private configuredHash(): string {
    if (!this.wasmHash) throw new Error("Stellar allowance contract code has not been configured on Testnet yet.");
    return this.wasmHash;
  }

  private async network(): Promise<AllowanceRpc> {
    const server = this.serverFactory();
    const network = await server.getNetwork();
    if (network.passphrase !== TESTNET) throw new Error("Stellar RPC is not on Testnet.");
    return server;
  }

  private async read(server: AllowanceRpc, contractId: string, wasmHash: string): Promise<StellarAllowanceState> {
    const id = validContract(contractId);
    const entry = await server.getContractData(id, xdr.ScVal.scvLedgerKeyContractInstance());
    const instance = entry.val.contractData().val().instance();
    const preliminary = decodeAllowance(id, instance, wasmHash, 0n);
    const account = await server.getAccount(preliminary.owner);
    const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: TESTNET })
      .addOperation(new Contract(NATIVE_ASSET).call("balance", Address.fromString(id).toScVal())).setTimeout(30).build();
    const simulation = await server.simulateTransaction(tx);
    if (!rpc.Api.isSimulationSuccess(simulation) || !simulation.result) throw new Error("Could not verify the allowance token balance.");
    return decodeAllowance(id, instance, wasmHash, BigInt(scValToNative(simulation.result.retval)));
  }

  async state(contractId: string): Promise<StellarAllowanceState> {
    const code = this.configuredHash();
    return this.read(await this.network(), contractId, code);
  }

  async prepare(vaultId: string, request: StellarAllowanceRequest): Promise<StellarPreparedAllowance> {
    const code = this.configuredHash();
    const server = await this.network();
    const now = Math.floor(Date.now() / 1000);
    for (const [id, intent] of this.intents) if (intent.prepared.expiresAt <= now) this.intents.delete(id);
    if (this.intents.size >= MAX_INTENTS) throw new Error("Too many pending reviews. Try again shortly.");
    const state = request.action === "create" ? undefined : await this.read(server, request.contractId, code);
    const { signer, contractId, operation } = allowanceOperation(request, code, now, state);
    const account = await server.getAccount(signer);
    const unsigned = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: TESTNET })
      .addOperation(operation).setTimeout(INTENT_LIFETIME).build();
    const prepared = await server.prepareTransaction(unsigned);
    const expiresAt = Number(prepared.timeBounds?.maxTime);
    if (!Number.isSafeInteger(expiresAt) || expiresAt <= now) throw new Error("The review has expired.");
    const result: StellarPreparedAllowance = {
      id: crypto.randomUUID(), hash: prepared.hash().toString("hex"), contractId, action: request.action, signer,
      unsignedXdr: prepared.toXDR(), feeXlm: formatXlmUnits(BigInt(prepared.fee)), expiresAt,
    };
    this.intents.set(result.id, { vaultId, prepared: result });
    return result;
  }

  async submit(vaultId: string, id: string, signedXdr: string): Promise<StellarAllowanceConfirmation> {
    const intent = this.intents.get(id);
    if (!intent || intent.vaultId !== vaultId) throw new Error("Review expired or belongs to another account. Check transaction history before retrying.");
    const prepared = intent.prepared;
    if (prepared.expiresAt <= Math.floor(Date.now() / 1000)) throw new Error("Review expired. Prepare a new transaction.");
    const signed = verifySignedAllowance(prepared, signedXdr);
    this.intents.delete(id); // Never submit the same review twice.
    try {
      const server = await this.network();
      const result = await server.sendTransaction(signed);
      if (result.hash !== prepared.hash) return { status: "unknown", hash: prepared.hash };
      if (result.status === "ERROR") return { status: "failed", hash: prepared.hash };
      return { status: "pending", hash: prepared.hash };
    } catch {
      return { status: "unknown", hash: prepared.hash };
    }
  }

  async confirmation(txHash: string, expiresAt: number): Promise<StellarAllowanceConfirmation> {
    if (!/^[0-9a-f]{64}$/.test(txHash)) throw new Error("Invalid transaction hash.");
    const result = await (await this.network()).getTransaction(txHash);
    if (result.status === rpc.Api.GetTransactionStatus.SUCCESS) return { status: "confirmed", hash: txHash, ledger: result.ledger };
    if (result.status === rpc.Api.GetTransactionStatus.FAILED) return { status: "failed", hash: txHash, ledger: result.ledger };
    if (result.oldestLedgerCloseTime <= expiresAt && result.latestLedgerCloseTime > expiresAt) return { status: "expired", hash: txHash };
    if (result.oldestLedgerCloseTime > expiresAt) return { status: "unknown", hash: txHash };
    return { status: "pending", hash: txHash };
  }
}
