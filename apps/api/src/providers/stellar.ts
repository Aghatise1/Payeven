import crypto from "node:crypto";
import {
  StrKey,
  Asset,
  Horizon,
  Keypair,
  Memo,
  Networks,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import { NGN_PER_XLM, stellarExplorerTxUrl, type TaskRecipient } from "@payfair/shared";
import { parseNonNegativeXlmToStroops } from "../services/stellarFinanceEngine.js";

export interface HorizonAccountSnapshot {
  assets?: Array<{ code: string; issuer: string; balance: string }>;
  publicKey: string;
  totalStroops: bigint;
  subentryCount: number;
  numSponsoring: number;
  numSponsored: number;
  sellingLiabilitiesStroops: bigint;
  baseReserveStroops: bigint;
  baseFeeStroops: bigint;
  maxFeeStroops: bigint;
  sequence: string;
}

export interface HorizonVerifiedTransaction {
  hash: string;
  successful: boolean;
  ledger: number;
  sourceAccount: string;
  feeChargedStroops: bigint;
  memo: string | null;
  createdAt: string;
  operations: Array<{
    id: string;
    type: string;
    from: string;
    to: string;
    assetType: string;
    assetCode?: string;
    assetIssuer?: string;
    amountStroops: bigint;
  }>;
}

export interface HorizonIncomingPayment {
  operationId: string;
  txHash: string;
  transactionSuccessful: boolean;
  from: string;
  to: string;
  assetType: string;
  amountStroops: bigint;
  memo: string | null;
  createdAt: string;
}

// Convert each recipient independently, rounding once to the nearest stroop.
export function payoutStroops(ngn: number) {
  const kobo = Math.round(ngn * 100);
  if (!Number.isSafeInteger(kobo) || kobo < 1 || kobo > 5_000_000_000 || kobo / 100 !== ngn)
    throw new Error("Use a positive amount with at most two decimal places, up to ₦50 million.");
  return Math.round(kobo * 100000 / NGN_PER_XLM);
}

export function payoutDestinations(recipients: TaskRecipient[]) {
  if (!recipients.length || recipients.length > 50) throw new Error("Choose 1 to 50 recipients.");
  const addresses = recipients.map(r => {
    payoutStroops(r.amountNgn);
    return r.stellarAddress?.trim() || "";
  });
  if (recipients.every(r => r.stellarAddress === undefined)) return null;
  if (!addresses.every(address => StrKey.isValidEd25519PublicKey(address)))
    throw new Error("Every recipient needs a valid Stellar address. No payment sent.");
  return addresses;
}

export interface ProvisionedStellarVault {
  mainPublicKey: string;
  mainSecretKey: string;
  yieldPublicKey: string;
  yieldSecretKey: string;
  fundedOnTestnet: boolean;
}

export interface StellarSettlementResult {
  settledOnChain: boolean;
  txHash: string | null;
  explorerUrl: string | null;
  note: string;
}

export class StellarTestnetProvider {
  private readonly horizonUrl: string;
  private readonly friendbotUrl: string;
  private readonly server: Horizon.Server;
  private readonly networkPassphrase = Networks.TESTNET;

  constructor() {
    this.horizonUrl =
      process.env.STELLAR_HORIZON_URL || "https://horizon-testnet.stellar.org";
    this.friendbotUrl =
      process.env.STELLAR_FRIENDBOT_URL || "https://friendbot.stellar.org";
    this.server = new Horizon.Server(this.horizonUrl);
  }

  public async fundWithFriendbot(publicKey: string): Promise<boolean> {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 9000);
      const res = await fetch(
        `${this.friendbotUrl}?addr=${encodeURIComponent(publicKey)}`,
        { signal: controller.signal }
      );
      clearTimeout(timeout);
      return res.ok;
    } catch {
      return false;
    }
  }

  public async getTestnetXlmBalance(publicKey: string): Promise<string | null> {
    const result = await fetch(`${this.horizonUrl.replace(/\/$/, "")}/accounts/${encodeURIComponent(publicKey)}`, {
      signal: AbortSignal.timeout(7000),
    });
    if (result.status === 404) return null;
    if (!result.ok) throw new Error("Stellar Testnet is temporarily unavailable.");
    const account = await result.json() as { balances: Array<{ asset_type: string; balance: string }> };
    return account.balances.find((item) => item.asset_type === "native")?.balance ?? null;
  }

  /**
   * Fetches a server-trusted Stellar Testnet account snapshot including exact native balance,
   * subentries, sponsorships, selling liabilities, sequence number, ledger base reserve, and fee bounds.
   */
  public async getTestnetAccountSnapshot(publicKey: string): Promise<HorizonAccountSnapshot | null> {
    if (!StrKey.isValidEd25519PublicKey(publicKey)) return null;
    const base = this.horizonUrl.replace(/\/$/, "");
    const accRes = await fetch(`${base}/accounts/${encodeURIComponent(publicKey)}`, {
      signal: AbortSignal.timeout(7000),
    });
    if (accRes.status === 404) return null;
    if (!accRes.ok) throw new Error("Stellar Testnet account lookup failed.");
    const acc = (await accRes.json()) as {
      sequence: string;
      subentry_count?: number;
      num_sponsoring?: number;
      num_sponsored?: number;
      balances: Array<{ asset_type: string; balance: string; asset_code?: string; asset_issuer?: string; selling_liabilities?: string }>;
    };
    const native = acc.balances.find((b) => b.asset_type === "native");
    if (!native?.balance) throw new Error("Missing XLM balance from Stellar Testnet.");
    const totalStroops = parseNonNegativeXlmToStroops(native.balance);
    const assets = acc.balances.flatMap(item => {
      if (!item.asset_code || !item.asset_issuer || !/^\d+(?:\.\d{1,7})?$/.test(item.balance)) return [];
      return [{ code: item.asset_code, issuer: item.asset_issuer, balance: item.balance }];
    });
    const sellingLiabilitiesStroops = parseNonNegativeXlmToStroops(native?.selling_liabilities ?? "0");

    let baseFeeStroops = 100n;
    let maxFeeStroops = 1000n;
    try {
      const feeRes = await fetch(`${base}/fee_stats`, { signal: AbortSignal.timeout(4000) });
      if (feeRes.ok) {
        const feeStats = (await feeRes.json()) as {
          last_ledger_base_fee?: string;
          fee_charged?: { p90?: string; mode?: string };
        };
        if (feeStats.last_ledger_base_fee && /^\d+$/.test(feeStats.last_ledger_base_fee)) {
          baseFeeStroops = BigInt(feeStats.last_ledger_base_fee);
        }
        const p90 = feeStats.fee_charged?.p90;
        if (p90 && /^\d+$/.test(p90)) {
          const parsedP90 = BigInt(p90);
          maxFeeStroops = parsedP90 > baseFeeStroops ? parsedP90 : baseFeeStroops;
        } else {
          maxFeeStroops = baseFeeStroops * 10n;
        }
      }
    } catch {
      // Safe fallback to protocol base fee bounds
    }

    let baseReserveStroops = 5_000_000n;
    try {
      const ledgerRes = await fetch(`${base}/ledgers?order=desc&limit=1`, { signal: AbortSignal.timeout(4000) });
      if (ledgerRes.ok) {
        const ledgerData = (await ledgerRes.json()) as {
          _embedded?: { records?: Array<{ base_reserve_in_stroops?: number }> };
        };
        const rawReserve = ledgerData._embedded?.records?.[0]?.base_reserve_in_stroops;
        if (typeof rawReserve === "number" && Number.isInteger(rawReserve) && rawReserve > 0) {
          baseReserveStroops = BigInt(rawReserve);
        }
      }
    } catch {
      // Default Stellar Testnet base reserve = 0.5 XLM (5,000,000 stroops)
    }

    return {
      publicKey,
      totalStroops,
      assets,
      subentryCount: Math.max(0, Number(acc.subentry_count ?? 0)),
      numSponsoring: Math.max(0, Number(acc.num_sponsoring ?? 0)),
      numSponsored: Math.max(0, Number(acc.num_sponsored ?? 0)),
      sellingLiabilitiesStroops,
      baseReserveStroops,
      baseFeeStroops,
      maxFeeStroops,
      sequence: String(acc.sequence),
    };
  }

  public async submitSignedTransactionXdr(signedXdr: string): Promise<{ hash: string; timedOut: boolean }> {
    const tx = TransactionBuilder.fromXDR(signedXdr, this.networkPassphrase);
    const hash = tx.hash().toString("hex");
    try {
      const submitted = await this.server.submitTransaction(tx);
      return { hash: submitted.hash || hash, timedOut: false };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      const status = (error as { response?: { status?: number } })?.response?.status;
      if (status === 504 || /timeout|timed out|abort|ECONNRESET|ETIMEDOUT/i.test(msg)) {
        return { hash, timedOut: true };
      }
      throw error;
    }
  }

  public async getConfirmedTransactionOperations(txHash: string): Promise<HorizonVerifiedTransaction | null> {
    const base = this.horizonUrl.replace(/\/$/, "");
    const txRes = await fetch(`${base}/transactions/${encodeURIComponent(txHash)}`, {
      signal: AbortSignal.timeout(7000),
    });
    if (txRes.status === 404) return null;
    if (!txRes.ok) throw new Error("Unable to verify transaction on Stellar Testnet.");
    const tx = (await txRes.json()) as {
      hash: string;
      successful: boolean;
      ledger: number;
      source_account: string;
      fee_charged: string;
      memo?: string;
      created_at: string;
    };
    const opsRes = await fetch(`${base}/transactions/${encodeURIComponent(txHash)}/operations?limit=100`, {
      signal: AbortSignal.timeout(7000),
    });
    if (!opsRes.ok) throw new Error("Unable to verify transaction operations on Stellar Testnet.");
    const opsJson = (await opsRes.json()) as {
      _embedded?: {
        records?: Array<{
          id: string;
          type: string;
          from?: string;
          to?: string;
          funder?: string;
          account?: string;
          starting_balance?: string;
          asset_type?: string;
          asset_code?: string;
          asset_issuer?: string;
          amount?: string;
        }>;
      };
    };
    const operations = (opsJson._embedded?.records ?? [])
      .filter((op) => op.type === "payment" || op.type === "create_account")
      .map((op) =>
        op.type === "create_account"
          ? {
              id: String(op.id),
              type: "create_account",
              from: String(op.funder ?? ""),
              to: String(op.account ?? ""),
              assetType: "native",
              amountStroops: parseNonNegativeXlmToStroops(op.starting_balance ?? "0"),
            }
          : {
              id: String(op.id),
              type: String(op.type),
              from: String(op.from ?? ""),
              to: String(op.to ?? ""),
              assetType: String(op.asset_type ?? ""),
              assetCode: op.asset_code ? String(op.asset_code) : undefined,
              assetIssuer: op.asset_issuer ? String(op.asset_issuer) : undefined,
              amountStroops: parseNonNegativeXlmToStroops(op.amount ?? "0"),
            }
      );
    return {
      hash: String(tx.hash),
      successful: Boolean(tx.successful),
      ledger: Number(tx.ledger ?? 0),
      sourceAccount: String(tx.source_account),
      feeChargedStroops: /^\d+$/.test(String(tx.fee_charged ?? "")) ? BigInt(tx.fee_charged) : 0n,
      memo: tx.memo ? String(tx.memo) : null,
      createdAt: String(tx.created_at),
      operations,
    };
  }

  public async getIncomingAccountPayments(publicKey: string, limit = 30): Promise<HorizonIncomingPayment[]> {
    if (!StrKey.isValidEd25519PublicKey(publicKey)) return [];
    const base = this.horizonUrl.replace(/\/$/, "");
    const res = await fetch(
      `${base}/accounts/${encodeURIComponent(publicKey)}/payments?order=desc&limit=${Math.min(limit, 50)}&join=transactions`,
      { signal: AbortSignal.timeout(7000) }
    );
    if (res.status === 404) return [];
    if (!res.ok) throw new Error("Unable to fetch incoming Stellar Testnet payments.");
    const data = (await res.json()) as {
      _embedded?: {
        records?: Array<{
          id: string;
          type: string;
          transaction_hash: string;
          transaction_successful: boolean;
          from?: string;
          to?: string;
          asset_type?: string;
          amount?: string;
          created_at: string;
          transaction?: { memo?: string };
        }>;
      };
    };
    return (data._embedded?.records ?? [])
      .filter((r) => r.type === "payment" && r.to === publicKey)
      .map((r) => ({
        operationId: String(r.id),
        txHash: String(r.transaction_hash),
        transactionSuccessful: Boolean(r.transaction_successful),
        from: String(r.from ?? ""),
        to: String(r.to ?? ""),
        assetType: String(r.asset_type ?? ""),
        amountStroops: parseNonNegativeXlmToStroops(r.amount ?? "0"),
        memo: r.transaction?.memo ? String(r.transaction.memo) : null,
        createdAt: String(r.created_at),
      }));
  }

  public async sendTestnetXlm(secret: string, destination: string, amount: string, memo?: string): Promise<string> {
    const signer = Keypair.fromSecret(secret);
    const source = await this.server.loadAccount(signer.publicKey());
    const fee = await this.server.fetchBaseFee();
    const builder = new TransactionBuilder(source, {
      fee: String(Math.max(fee, 100)),
      networkPassphrase: this.networkPassphrase,
    }).addOperation(Operation.payment({ destination, asset: Asset.native(), amount }));
    if (memo) builder.addMemo(Memo.text(memo));
    const transaction = builder.setTimeout(30).build();
    transaction.sign(signer);
    try {
      return (await this.server.submitTransaction(transaction)).hash;
    } catch {
      const hash = transaction.hash().toString("hex");
      const confirmed = await this.server.transactions().transaction(hash).call().catch(() => null);
      if (confirmed?.successful) return hash;
      throw new Error(`Stellar did not confirm the transfer. Check transaction ${hash} on Stellar Testnet before retrying.`);
    }
  }

  public async provisionDemoVault(): Promise<ProvisionedStellarVault> {
    const mainKp = Keypair.random();
    const yieldKp = Keypair.random();

    const [mainFunded, yieldFunded] = await Promise.all([
      this.fundWithFriendbot(mainKp.publicKey()),
      this.fundWithFriendbot(yieldKp.publicKey()),
    ]);

    return {
      mainPublicKey: mainKp.publicKey(),
      mainSecretKey: mainKp.secret(),
      yieldPublicKey: yieldKp.publicKey(),
      yieldSecretKey: yieldKp.secret(),
      fundedOnTestnet: mainFunded && yieldFunded,
    };
  }

  public async submitYieldSweep(params: {
    mainSecretKey: string | null;
    yieldPublicKey: string;
    amountNgn: number;
    cardLast4: string;
  }): Promise<StellarSettlementResult> {
    if (!params.mainSecretKey) {
      return {
        settledOnChain: false,
        txHash: null,
        explorerUrl: null,
        note: "External Freighter vault — queued for client signature or Soroban delegation",
      };
    }

    const signer = Keypair.fromSecret(params.mainSecretKey);
    const amount = (payoutStroops(params.amountNgn) / 1e7).toFixed(7);
    const tx = new TransactionBuilder(await this.server.loadAccount(signer.publicKey()), {
      fee: String(Math.max(100, await this.server.fetchBaseFee())),
      networkPassphrase: this.networkPassphrase,
    }).addOperation(Operation.payment({
      destination: params.yieldPublicKey, asset: Asset.native(), amount,
    })).addMemo(Memo.text("PF:YIELD:" + params.cardLast4)).setTimeout(30).build();
    tx.sign(signer);
    return this.confirmPayment(tx);
  }

  private async confirmPayment(tx: ReturnType<TransactionBuilder["build"]>): Promise<StellarSettlementResult> {
    const hash = tx.hash().toString("hex");
    const result = await this.server.submitTransaction(tx).catch(() =>
      this.server.transactions().transaction(hash).call().catch(() => null)
    );
    if (!result?.successful || result.hash !== hash)
      throw new Error("Stellar did not confirm this payment. Check " + hash + " before retrying.");
    return { settledOnChain: true, txHash: hash, explorerUrl: stellarExplorerTxUrl(hash),
      note: "Confirmed on Stellar Testnet" };
  }

  public async submitAtomicBatchPayout(params: {
    mainSecretKey: string | null;
    tag: string;
    recipients: TaskRecipient[];
  }): Promise<StellarSettlementResult> {
    const destinations = payoutDestinations(params.recipients);
    if (!destinations) return {
      settledOnChain: false, txHash: null, explorerUrl: null,
      note: "Demo bill only. No merchant or bank transfer was sent.",
    };
    if (!params.mainSecretKey) throw new Error("A signing wallet is required. No payment sent.");
    const signer = Keypair.fromSecret(params.mainSecretKey);
    const builder = new TransactionBuilder(await this.server.loadAccount(signer.publicKey()), {
      fee: String(Math.max(100, await this.server.fetchBaseFee())),
      networkPassphrase: this.networkPassphrase,
    });
    params.recipients.forEach((recipient, index) => builder.addOperation(Operation.payment({
      destination: destinations[index],
      asset: Asset.native(),
      amount: (payoutStroops(recipient.amountNgn) / 1e7).toFixed(7),
    })));
    const memo = "PF:BATCH:" + params.tag;
    const tx = builder.addMemo(Memo.text(Buffer.byteLength(memo) <= 28 ? memo : "PF:BATCH"))
      .setTimeout(30).build();
    tx.sign(signer);
    return this.confirmPayment(tx);
  }

  public async anchorTurboAgreement(params: {
    mainSecretKey: string | null;
    agreementPayload: string;
  }): Promise<{ agreementHash: string; settlement: StellarSettlementResult }> {
    const agreementHash = crypto
      .createHash("sha256")
      .update(params.agreementPayload)
      .digest("hex");

    if (!params.mainSecretKey) {
      return {
        agreementHash,
        settlement: {
          settledOnChain: false,
          txHash: null,
          explorerUrl: null,
          note: "Agreement hash computed locally for Freighter session",
        },
      };
    }

    try {
      const sourceKp = Keypair.fromSecret(params.mainSecretKey);
      const sourceAccount = await this.server.loadAccount(sourceKp.publicKey());
      const fee = await this.server.fetchBaseFee();

      const tx = new TransactionBuilder(sourceAccount, {
        fee: String(Math.max(fee, 100)),
        networkPassphrase: this.networkPassphrase,
      })
        .addOperation(
          Operation.manageData({
            name: "payfair_turbo_policy",
            value: agreementHash.slice(0, 64),
          })
        )
        .addMemo(Memo.text("PF:TURBO:SIGNED"))
        .setTimeout(30)
        .build();

      tx.sign(sourceKp);
      const response = await this.server.submitTransaction(tx);
      return {
        agreementHash,
        settlement: {
          settledOnChain: true,
          txHash: response.hash,
          explorerUrl: stellarExplorerTxUrl(response.hash),
          note: "Turbo Autonomy Agreement hash anchored on Stellar Testnet",
        },
      };
    } catch (error) {
      return {
        agreementHash,
        settlement: {
          settledOnChain: false,
          txHash: null,
          explorerUrl: null,
          note: `Testnet RPC fallback: ${error instanceof Error ? error.message : "offline"}`,
        },
      };
    }
  }

  public async anchorKillSwitchRevocation(
    mainSecretKey: string | null
  ): Promise<StellarSettlementResult> {
    if (!mainSecretKey) {
      return {
        settledOnChain: false,
        txHash: null,
        explorerUrl: null,
        note: "Kill switch activated locally",
      };
    }
    try {
      const sourceKp = Keypair.fromSecret(mainSecretKey);
      const sourceAccount = await this.server.loadAccount(sourceKp.publicKey());
      const fee = await this.server.fetchBaseFee();

      const tx = new TransactionBuilder(sourceAccount, {
        fee: String(Math.max(fee, 100)),
        networkPassphrase: this.networkPassphrase,
      })
        .addOperation(
          Operation.manageData({
            name: "payfair_turbo_policy",
            value: null,
          })
        )
        .addMemo(Memo.text("PF:KILLSWITCH"))
        .setTimeout(30)
        .build();

      tx.sign(sourceKp);
      const response = await this.server.submitTransaction(tx);
      return {
        settledOnChain: true,
        txHash: response.hash,
        explorerUrl: stellarExplorerTxUrl(response.hash),
        note: "Autonomy policy revoked on Stellar Testnet",
      };
    } catch (error) {
      return {
        settledOnChain: false,
        txHash: null,
        explorerUrl: null,
        note: `Testnet RPC fallback: ${error instanceof Error ? error.message : "offline"}`,
      };
    }
  }
}
