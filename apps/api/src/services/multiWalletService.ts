import type {
  ChainWalletAccount,
  MultiWalletPortfolio,
  WalletChainId,
} from "@payfair/shared";
import type { PayFairDatabase } from "../db/database.js";
import type { PayFairService } from "./payfairService.js";
import { getRate } from "./naira.js";
import {
  chainSecretAad,
  decryptWalletSecret,
  encryptWalletSecret,
  vaultSecretAad,
} from "./secretVault.js";
import {
  generateValidChainKeypair,
  verifyChainAddressIntegrity,
} from "./walletCrypto.js";

interface ChainSpec {
  chainId: WalletChainId;
  name: string;
  network: string;
  family: ChainWalletAccount["family"];
  symbol: string;
  usdRate: number;
  rpcUrl: string;
  faucetUrl: string;
  explorerPrefix: string;
  isPrimary: boolean;
}

const CHAIN_SPECS: readonly ChainSpec[] = [
  {
    chainId: "stellar",
    name: "Stellar",
    network: "Testnet",
    family: "STELLAR",
    symbol: "XLM",
    usdRate: 0.12,
    rpcUrl: "https://horizon-testnet.stellar.org",
    faucetUrl: "https://laboratory.stellar.org/#account-creator?network=test",
    explorerPrefix: "https://stellar.expert/explorer/testnet/account/",
    isPrimary: true,
  },
  {
    chainId: "ethereum",
    name: "Ethereum",
    network: "Sepolia Testnet",
    family: "EVM",
    symbol: "ETH",
    usdRate: 3200,
    rpcUrl: "https://ethereum-sepolia-rpc.publicnode.com",
    faucetUrl: "https://www.alchemy.com/faucets/ethereum-sepolia",
    explorerPrefix: "https://sepolia.etherscan.io/address/",
    isPrimary: true,
  },
  {
    chainId: "base",
    name: "Base",
    network: "Base Sepolia",
    family: "EVM",
    symbol: "ETH",
    usdRate: 3200,
    rpcUrl: "https://sepolia.base.org",
    faucetUrl: "https://www.alchemy.com/faucets/base-sepolia",
    explorerPrefix: "https://sepolia.basescan.org/address/",
    isPrimary: false,
  },
  {
    chainId: "polygon",
    name: "Polygon",
    network: "Amoy Testnet",
    family: "EVM",
    symbol: "POL",
    usdRate: 0.5,
    rpcUrl: "https://rpc-amoy.polygon.technology",
    faucetUrl: "https://faucet.polygon.technology/",
    explorerPrefix: "https://amoy.polygonscan.com/address/",
    isPrimary: false,
  },
  {
    chainId: "solana",
    name: "Solana",
    network: "Devnet",
    family: "SVM",
    symbol: "SOL",
    usdRate: 160,
    rpcUrl: "https://api.devnet.solana.com",
    faucetUrl: "https://faucet.solana.com/",
    explorerPrefix: "https://explorer.solana.com/address/",
    isPrimary: false,
  },
  {
    chainId: "ton",
    name: "TON",
    network: "Testnet",
    family: "TON",
    symbol: "TON",
    usdRate: 5.0,
    rpcUrl: "https://testnet.toncenter.com/api/v2",
    faucetUrl: "https://t.me/testgiver_ton_bot",
    explorerPrefix: "https://testnet.tonviewer.com/",
    isPrimary: false,
  },
  {
    chainId: "sui",
    name: "Sui",
    network: "Testnet",
    family: "MOVE",
    symbol: "SUI",
    usdRate: 2.0,
    rpcUrl: "https://fullnode.testnet.sui.io:443",
    faucetUrl: "https://faucet.sui.io/",
    explorerPrefix: "https://suiscan.xyz/testnet/account/",
    isPrimary: false,
  },
];

async function fetchOnChainNativeBalance(
  spec: ChainSpec,
  address: string
): Promise<number | null> {
  if (!address) return null;
  try {
    if (spec.chainId === "stellar") {
      const r = await fetch(`${spec.rpcUrl}/accounts/${encodeURIComponent(address)}`, {
        signal: AbortSignal.timeout(6_000),
      });
      if (!r.ok) return 0;
      const data = await r.json() as {
        balances?: Array<{ asset_type: string; balance: string }>;
      };
      const native = data.balances?.find((b) => b.asset_type === "native");
      return native ? Number(native.balance) : 0;
    }

    if (spec.family === "EVM") {
      const r = await fetch(spec.rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "eth_getBalance",
          params: [address, "latest"],
        }),
        signal: AbortSignal.timeout(6_000),
      });
      if (!r.ok) return null;
      const data = await r.json() as { result?: string };
      if (!data.result) return null;
      return Number(BigInt(data.result)) / 1e18;
    }

    if (spec.chainId === "solana") {
      const r = await fetch(spec.rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "getBalance",
          params: [address],
        }),
        signal: AbortSignal.timeout(6_000),
      });
      if (!r.ok) return null;
      const data = await r.json() as { result?: { value?: number } };
      return typeof data.result?.value === "number" ? data.result.value / 1e9 : null;
    }

    if (spec.chainId === "sui") {
      const r = await fetch(spec.rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "suix_getBalance",
          params: [address],
        }),
        signal: AbortSignal.timeout(6_000),
      });
      if (!r.ok) return null;
      const data = await r.json() as { result?: { totalBalance?: string } };
      return data.result?.totalBalance ? Number(data.result.totalBalance) / 1e9 : 0;
    }

    if (spec.chainId === "ton") {
      const r = await fetch(
        `${spec.rpcUrl}/getAddressBalance?address=${encodeURIComponent(address)}`,
        { signal: AbortSignal.timeout(6_000) }
      );
      if (!r.ok) return null;
      const data = await r.json() as { ok?: boolean; result?: string };
      return data.ok && data.result ? Number(data.result) / 1e9 : 0;
    }
  } catch {
    return null;
  }
  return null;
}

interface WalletChainRow {
  chain_id: WalletChainId;
  address: string;
  secret_key: string | null;
  balance_native: number;
  usd_rate: number;
  balance_usd: number;
}

export class MultiWalletService {
  constructor(
    private readonly db: PayFairDatabase,
    private readonly payfair: PayFairService
  ) {}

  private decryptChainSecret(vaultId: string, chainId: string, stored: string | null): string | null {
    if (!stored) return null;
    try {
      return decryptWalletSecret(stored, chainSecretAad(vaultId, chainId));
    } catch {
      return null;
    }
  }

  public async getPortfolio(vaultId: string): Promise<MultiWalletPortfolio> {
    const records = await this.db.db.prepare(
      "SELECT v.stellar_public_key, v.stellar_secret_key, c.chain_id, c.address, c.secret_key, c.balance_native, c.usd_rate, c.balance_usd FROM vaults v LEFT JOIN wallet_chains c ON c.vault_id = v.id WHERE v.id = ?"
    ).all(vaultId) as unknown as Array<
      | { stellar_public_key: string | null; stellar_secret_key: string | null; chain_id: null }
      | (WalletChainRow & { stellar_public_key: string | null; stellar_secret_key: string | null })
    >;
    if (records.length === 0) throw new Error("Vault not found.");
    const rows = records.filter(
      (row): row is WalletChainRow & { stellar_public_key: string | null; stellar_secret_key: string | null } =>
        row.chain_id !== null
    );
    const byChain = new Map(rows.map(row => [row.chain_id, row]));
    const stellarAddress = records[0].stellar_public_key || byChain.get("stellar")?.address || "";
    const stellarSecret = records[0].stellar_secret_key
      ? decryptWalletSecret(records[0].stellar_secret_key, vaultSecretAad(vaultId, "stellar"))
      : null;
    const hasWallet = Boolean(stellarAddress) || rows.length > 0;

    const chains: ChainWalletAccount[] = CHAIN_SPECS.map((spec) => {
      const row = byChain.get(spec.chainId);
      const address =
        spec.chainId === "stellar"
          ? stellarAddress
          : row?.address || "";
      const plainSecret =
        spec.chainId === "stellar"
          ? stellarSecret
          : this.decryptChainSecret(vaultId, spec.chainId, row?.secret_key ?? null);
      const addressValid = verifyChainAddressIntegrity(spec.family, address, plainSecret);
      const balanceUsd = Number((row?.balance_usd ?? 0).toFixed(2));
      const balanceNative = Number((row?.balance_native ?? 0).toFixed(6));
      return {
        chainId: spec.chainId,
        name: spec.name,
        network: spec.network,
        family: spec.family,
        symbol: spec.symbol,
        address,
        balanceNative,
        usdRate: spec.usdRate,
        balanceUsd,
        faucetUrl: addressValid ? spec.faucetUrl : "",
        explorerUrl: address && addressValid ? `${spec.explorerPrefix}${address}` : spec.explorerPrefix,
        isPrimary: spec.isPrimary,
      };
    });

    const totalUsd = Number(
      chains.reduce((sum, c) => sum + c.balanceUsd, 0).toFixed(2)
    );
    const evmRow = byChain.get("ethereum") || byChain.get("base") || byChain.get("polygon");

    return {
      hasWallet,
      primaryStellarAddress: stellarAddress,
      primaryEvmAddress: evmRow?.address || "",
      totalUsd,
      totalNgn: totalUsd ? await getRate().then(fx=>fx ? Math.round(totalUsd*fx.rate*100)/100 : null) : 0,
      chains,
    };
  }

  public async createUnifiedWallet(vaultId: string): Promise<MultiWalletPortfolio> {
    let snap = await this.payfair.getDashboardSnapshot(vaultId);
    if (!snap.vault.stellarPublicKey) {
      snap = await this.payfair.createTestnetWallet(vaultId);
    }

    const now = new Date().toISOString();
    const existingRows = await this.db.db
      .prepare("SELECT chain_id, address, secret_key, balance_native, balance_usd FROM wallet_chains WHERE vault_id = ?")
      .all(vaultId) as unknown as Array<{
      chain_id: string;
      address: string;
      secret_key: string | null;
      balance_native: number;
      balance_usd: number;
    }>;
    const existingMap = new Map(existingRows.map((r) => [r.chain_id, r]));

    // Reuse an existing valid EVM keypair if present, otherwise generate a fresh secp256k1/Keccak-256 keypair.
    let sharedEvm: { address: string; secretKey: string | null } | null = null;
    for (const evmId of ["ethereum", "base", "polygon"] as const) {
      const row = existingMap.get(evmId);
      if (!row) continue;
      const plain = this.decryptChainSecret(vaultId, evmId, row.secret_key);
      if (verifyChainAddressIntegrity("EVM", row.address, plain)) {
        sharedEvm = { address: row.address, secretKey: plain };
        break;
      }
    }
    if (!sharedEvm) {
      sharedEvm = generateValidChainKeypair("EVM");
    }

    const insert = this.db.db.prepare(
      `INSERT INTO wallet_chains (
        id, vault_id, chain_id, family, network_name, symbol,
        address, secret_key, balance_native, usd_rate, balance_usd, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(vault_id, chain_id) DO NOTHING`
    );

    const repair = this.db.db.prepare(
      `UPDATE wallet_chains SET address = ?, secret_key = ? WHERE vault_id = ? AND chain_id = ?`
    );

    for (const spec of CHAIN_SPECS) {
      const existing = existingMap.get(spec.chainId);
      if (existing) {
        // Preserve all existing valid addresses and any row with a non-zero balance.
        if (spec.chainId === "stellar") continue;
        const hasBalance = existing.balance_native > 0 || existing.balance_usd > 0;
        const plain = this.decryptChainSecret(vaultId, spec.chainId, existing.secret_key);
        const valid = verifyChainAddressIntegrity(spec.family, existing.address, plain);
        if (valid || hasBalance) continue;

        // Safe zero-balance repair for legacy invalid EVM/Sui/TON rows
        const replacement =
          spec.family === "EVM" ? sharedEvm : generateValidChainKeypair(spec.family);
        const encryptedSec = replacement.secretKey
          ? encryptWalletSecret(replacement.secretKey, chainSecretAad(vaultId, spec.chainId))
          : null;
        await repair.run(replacement.address, encryptedSec, vaultId, spec.chainId);
        continue;
      }

      let addr = "";
      let encryptedSec: string | null = null;
      if (spec.chainId === "stellar") {
        addr = snap.vault.stellarPublicKey;
        encryptedSec = null;
      } else if (spec.family === "EVM") {
        addr = sharedEvm.address;
        encryptedSec = sharedEvm.secretKey
          ? encryptWalletSecret(sharedEvm.secretKey, chainSecretAad(vaultId, spec.chainId))
          : null;
      } else {
        const gen = generateValidChainKeypair(spec.family);
        addr = gen.address;
        encryptedSec = gen.secretKey
          ? encryptWalletSecret(gen.secretKey, chainSecretAad(vaultId, spec.chainId))
          : null;
      }
      await insert.run(
        this.db.generateId("wc"),
        vaultId,
        spec.chainId,
        spec.family,
        spec.network,
        spec.symbol,
        addr,
        encryptedSec,
        0,
        spec.usdRate,
        0,
        now
      );
    }

    return await this.getPortfolio(vaultId);
  }

  /**
   * Queries live public Testnet RPCs across all 7 chains and updates balances whenever real on-chain funds exist.
   */
  public async syncOnChainBalances(vaultId: string): Promise<{
    portfolio: MultiWalletPortfolio;
    syncedChains: WalletChainId[];
  }> {
    const portfolio = await this.getPortfolio(vaultId);
    if (!portfolio.hasWallet) {
      return { portfolio, syncedChains: [] };
    }

    const syncedChains: WalletChainId[] = [];
    const update = this.db.db.prepare(
      `UPDATE wallet_chains
       SET balance_native = CASE WHEN chain_id = 'stellar' OR balance_native < ? THEN ? ELSE balance_native END,
           balance_usd = CASE WHEN chain_id = 'stellar' OR balance_usd < ? THEN ? ELSE balance_usd END
       WHERE vault_id = ? AND chain_id = ?`
    );

    await Promise.all(
      CHAIN_SPECS.map(async (spec) => {
        const chain = portfolio.chains.find((c) => c.chainId === spec.chainId);
        if (!chain?.address) return;
        const liveNative = await fetchOnChainNativeBalance(spec, chain.address);
        if (liveNative !== null) {
          syncedChains.push(spec.chainId);
          const liveUsd = Number((liveNative * spec.usdRate).toFixed(2));
          await update.run(liveNative, liveNative, liveUsd, liveUsd, vaultId, spec.chainId);
        }
      })
    );

    return {
      portfolio: await this.getPortfolio(vaultId),
      syncedChains,
    };
  }

  public async requestChainFaucet(
    vaultId: string,
    chainId: WalletChainId
  ): Promise<{
    portfolio: MultiWalletPortfolio;
    note: string;
    mode: "ON_CHAIN" | "PENDING" | "SANDBOX_FALLBACK";
    txHash: string | null;
  }> {
    const spec = CHAIN_SPECS.find((c) => c.chainId === chainId);
    if (!spec) throw new Error("Unsupported blockchain network.");

    const current = await this.createUnifiedWallet(vaultId);
    const chain = current.chains.find((c) => c.chainId === chainId);
    const address = chain?.address || "";

    // Verify cryptographic address integrity before funding so users can never fund invalid or simulated addresses.
    if (chainId === "stellar") {
      const vaultRow = await this.db.db
        .prepare("SELECT stellar_public_key, stellar_secret_key FROM vaults WHERE id = ?")
        .get(vaultId) as { stellar_public_key: string; stellar_secret_key: string | null } | undefined;
      const plainStellar = vaultRow?.stellar_secret_key
        ? decryptWalletSecret(vaultRow.stellar_secret_key, vaultSecretAad(vaultId, "stellar"))
        : null;
      if (!vaultRow || !verifyChainAddressIntegrity("STELLAR", vaultRow.stellar_public_key, plainStellar)) {
        throw new Error("Stellar address is invalid or not verifiable and cannot be funded.");
      }
    } else {
      const chainRow = await this.db.db
        .prepare("SELECT address, secret_key FROM wallet_chains WHERE vault_id = ? AND chain_id = ?")
        .get(vaultId, chainId) as { address: string; secret_key: string | null } | undefined;
      const plainSecret = this.decryptChainSecret(vaultId, chainId, chainRow?.secret_key ?? null);
      if (!chainRow || !verifyChainAddressIntegrity(spec.family, chainRow.address, plainSecret)) {
        throw new Error(
          `${spec.name} address is not cryptographically verifiable and cannot be funded.`
        );
      }
    }

    // 1. Stellar Testnet — real on-chain Friendbot
    if (chainId === "stellar") {
      const funded = await this.payfair.requestTestnetFunds(vaultId);
      if (funded.balance === null) {
        return { portfolio: current, note: "Friendbot accepted the request. Sync to check for XLM.", mode: "PENDING", txHash: null };
      }
      const portfolio = await this.updateStellarBalance(vaultId, funded.balance);
      const note = funded.status === "already-funded" ? "This wallet already has Testnet XLM." : "Stellar Friendbot funded your wallet.";
      return { portfolio, note, mode: "ON_CHAIN", txHash: null };
    }

    // 2. Solana Devnet — real on-chain requestAirdrop JSON-RPC
    if (chainId === "solana" && address) {
      try {
        const r = await fetch(spec.rpcUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "requestAirdrop",
            params: [address, 100_000_000], // 0.1 SOL on Devnet
          }),
          signal: AbortSignal.timeout(10_000),
        });
        const data = await r.json() as { result?: string; error?: { message?: string } };
        if (r.ok && data.result) {
          const addedSol = 0.1;
          const addedUsd = Number((addedSol * spec.usdRate).toFixed(2));
          await this.db.db
            .prepare(
              `UPDATE wallet_chains SET balance_native = balance_native + ?, balance_usd = balance_usd + ? WHERE vault_id = ? AND chain_id = 'solana'`
            )
            .run(addedSol, addedUsd, vaultId);
          return {
            portfolio: await this.getPortfolio(vaultId),
            note: `Solana Devnet airdropped 0.1 SOL on-chain (tx ${data.result.slice(0, 10)}…).`,
            mode: "ON_CHAIN",
            txHash: data.result,
          };
        }
      } catch {
        // Rate-limited or offline — fall through cleanly
      }
    }

    // 3. Sui Testnet — real on-chain Sui gas faucet
    if (chainId === "sui" && address) {
      try {
        const r = await fetch("https://faucet.testnet.sui.io/v2/gas", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ FixedAmountRequest: { recipient: address } }),
          signal: AbortSignal.timeout(10_000),
        });
        if (r.ok) {
          const addedSui = 1;
          const addedUsd = Number((addedSui * spec.usdRate).toFixed(2));
          await this.db.db
            .prepare(
              `UPDATE wallet_chains SET balance_native = balance_native + ?, balance_usd = balance_usd + ? WHERE vault_id = ? AND chain_id = 'sui'`
            )
            .run(addedSui, addedUsd, vaultId);
          return {
            portfolio: await this.getPortfolio(vaultId),
            note: `Sui Testnet faucet sent 1 SUI on-chain to ${address.slice(0, 10)}….`,
            mode: "ON_CHAIN",
            txHash: null,
          };
        }
      } catch {
        // Fall through cleanly
      }
    }

    // 4. Sandbox fallback (when EVM/TON public faucets require CAPTCHA or Devnet rate-limits)
    const faucetUsd = 10;
    const faucetNative = Number((faucetUsd / spec.usdRate).toFixed(6));
    await this.db.db
      .prepare(
        `UPDATE wallet_chains
         SET balance_native = balance_native + ?,
             balance_usd = balance_usd + ?
         WHERE vault_id = ? AND chain_id = ?`
      )
      .run(faucetNative, faucetUsd, vaultId, chainId);

    return {
      portfolio: await this.getPortfolio(vaultId),
      note: `Credited $${faucetUsd.toFixed(2)} (${faucetNative} ${spec.symbol}) on ${spec.name} ${spec.network} (sandbox fallback — use Sync On-Chain after funding via official faucet).`,
      mode: "SANDBOX_FALLBACK",
      txHash: null,
    };
  }

  private async updateStellarBalance(vaultId: string, balance: string): Promise<MultiWalletPortfolio> {
    const stellar = CHAIN_SPECS[0];
    const native = Number(balance);
    const usd = Number((native * stellar.usdRate).toFixed(2));
    await this.db.db.prepare(
      "UPDATE wallet_chains SET balance_native = ?, balance_usd = ? WHERE vault_id = ? AND chain_id = 'stellar'"
    ).run(native, usd, vaultId);
    return this.getPortfolio(vaultId);
  }

  public async sendFromChain(
    vaultId: string,
    chainId: WalletChainId,
    input: { destination: string; amountUsd: number; memo?: string }
  ): Promise<{ portfolio: MultiWalletPortfolio; txRef: string; mode: "ON_CHAIN" }> {
    if (chainId !== "stellar") {
      throw new Error("On-chain sending is currently available on Stellar Testnet.");
    }
    const portfolio = await this.getPortfolio(vaultId);
    if (!portfolio.hasWallet) throw new Error("Create your PayEven wallet before sending.");
    const amount = (input.amountUsd / CHAIN_SPECS[0].usdRate).toFixed(7);
    if (Number(amount) <= 0) throw new Error("Amount is below the smallest supported XLM unit.");
    const txRef = await this.payfair.sendTestnetXlm(vaultId, input.destination, amount, input.memo);
    const updated = await this.payfair.getTestnetWalletBalance(vaultId)
      .then((balance) => balance === null ? portfolio : this.updateStellarBalance(vaultId, balance))
      .catch(() => portfolio);
    return { portfolio: updated, txRef, mode: "ON_CHAIN" };
  }
}
