import crypto from "node:crypto";
import type {
  ChainWalletAccount,
  MultiWalletPortfolio,
  WalletChainId,
} from "@payfair/shared";
import type { PayFairDatabase } from "../db/database.js";
import type { PayFairService } from "./payfairService.js";

const NGN_PER_USD = 1_550;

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

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function encodeBase58(bytes: Uint8Array): string {
  let num = BigInt(0);
  for (const b of bytes) {
    num = (num << BigInt(8)) + BigInt(b);
  }
  let encoded = "";
  while (num > BigInt(0)) {
    const rem = Number(num % BigInt(58));
    num = num / BigInt(58);
    encoded = BASE58_ALPHABET[rem] + encoded;
  }
  for (const b of bytes) {
    if (b === 0) encoded = "1" + encoded;
    else break;
  }
  return encoded || "1";
}

function generateChainAddress(family: ChainWalletAccount["family"]): {
  address: string;
  secretKey: string;
} {
  if (family === "EVM") {
    const secret = `0x${crypto.randomBytes(32).toString("hex")}`;
    const address = `0x${crypto.createHash("sha256").update(secret).digest("hex").slice(0, 40)}`;
    return { address, secretKey: secret };
  }
  if (family === "SVM") {
    // Generate a genuine Ed25519 keypair whose 32-byte raw public key encodes to a real Solana Devnet address
    const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
    const spki = publicKey.export({ type: "spki", format: "der" });
    const rawPub = spki.subarray(spki.length - 32);
    const pkcs8 = privateKey.export({ type: "pkcs8", format: "der" });
    const rawSec = pkcs8.subarray(pkcs8.length - 32);
    return {
      address: encodeBase58(rawPub),
      secretKey: Buffer.from(rawSec).toString("hex"),
    };
  }
  if (family === "TON") {
    const raw = crypto.randomBytes(36).toString("base64url").slice(0, 46);
    return {
      address: `0Q${raw}`,
      secretKey: crypto.randomBytes(32).toString("hex"),
    };
  }
  // MOVE (Sui 32-byte hex address)
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const spki = publicKey.export({ type: "spki", format: "der" });
  const rawPub = spki.subarray(spki.length - 32);
  const flagged = Buffer.concat([Buffer.from([0x00]), rawPub]);
  const suiAddr = `0x${crypto.createHash("sha256").update(flagged).digest("hex")}`;
  const pkcs8 = privateKey.export({ type: "pkcs8", format: "der" });
  const rawSec = pkcs8.subarray(pkcs8.length - 32);
  return {
    address: suiAddr,
    secretKey: `suiprivkey1${Buffer.from(rawSec).toString("hex")}`,
  };
}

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
  balance_native: number;
  usd_rate: number;
  balance_usd: number;
}

export class MultiWalletService {
  constructor(
    private readonly db: PayFairDatabase,
    private readonly payfair: PayFairService
  ) {}

  public async getPortfolio(vaultId: string): Promise<MultiWalletPortfolio> {
    const records = await this.db.db.prepare(
      "SELECT v.stellar_public_key, c.chain_id, c.address, c.balance_native, c.usd_rate, c.balance_usd FROM vaults v LEFT JOIN wallet_chains c ON c.vault_id = v.id WHERE v.id = ?"
    ).all(vaultId) as unknown as Array<{ stellar_public_key: string | null; chain_id: null } | (WalletChainRow & { stellar_public_key: string | null })>;
    if (records.length === 0) throw new Error("Vault not found.");
    const rows = records.filter((row): row is WalletChainRow & { stellar_public_key: string | null } => row.chain_id !== null);
    const byChain = new Map(rows.map(row => [row.chain_id, row]));
    const stellarAddress = records[0].stellar_public_key || byChain.get("stellar")?.address || "";
    const hasWallet = Boolean(stellarAddress) || rows.length > 0;

    const chains: ChainWalletAccount[] = CHAIN_SPECS.map((spec) => {
      const row = byChain.get(spec.chainId);
      const address =
        spec.chainId === "stellar"
          ? stellarAddress
          : row?.address || "";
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
        faucetUrl: spec.faucetUrl,
        explorerUrl: address ? `${spec.explorerPrefix}${address}` : spec.explorerPrefix,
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
      totalNgn: Math.round(totalUsd * NGN_PER_USD),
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
      .prepare("SELECT chain_id, address, secret_key FROM wallet_chains WHERE vault_id = ?")
      .all(vaultId) as unknown as Array<{
      chain_id: string;
      address: string;
      secret_key: string | null;
    }>;
    const existingMap = new Map(existingRows.map((r) => [r.chain_id, r]));

    const existingEvm =
      existingMap.get("ethereum") ||
      existingMap.get("base") ||
      existingMap.get("polygon");
    const sharedEvm = existingEvm
      ? { address: existingEvm.address, secretKey: existingEvm.secret_key || "" }
      : generateChainAddress("EVM");

    const insert = this.db.db.prepare(
      `INSERT INTO wallet_chains (
        id, vault_id, chain_id, family, network_name, symbol,
        address, secret_key, balance_native, usd_rate, balance_usd, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(vault_id, chain_id) DO NOTHING`
    );

    for (const spec of CHAIN_SPECS) {
      if (existingMap.has(spec.chainId)) continue;
      let addr = "";
      let sec: string | null = null;
      if (spec.chainId === "stellar") {
        addr = snap.vault.stellarPublicKey;
        sec = null;
      } else if (spec.family === "EVM") {
        addr = sharedEvm.address;
        sec = sharedEvm.secretKey;
      } else {
        const gen = generateChainAddress(spec.family);
        addr = gen.address;
        sec = gen.secretKey;
      }
      await insert.run(
        this.db.generateId("wc"),
        vaultId,
        spec.chainId,
        spec.family,
        spec.network,
        spec.symbol,
        addr,
        sec,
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
       SET balance_native = MAX(balance_native, ?),
           balance_usd = MAX(balance_usd, ?)
       WHERE vault_id = ? AND chain_id = ?`
    );

    await Promise.all(
      CHAIN_SPECS.map(async (spec) => {
        const chain = portfolio.chains.find((c) => c.chainId === spec.chainId);
        if (!chain?.address) return;
        const liveNative = await fetchOnChainNativeBalance(spec, chain.address);
        if (liveNative !== null) {
          syncedChains.push(spec.chainId);
          if (liveNative > 0) {
            const liveUsd = Number((liveNative * spec.usdRate).toFixed(2));
            await update.run(liveNative, liveUsd, vaultId, spec.chainId);
          }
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
    mode: "ON_CHAIN" | "SANDBOX_FALLBACK";
    txHash: string | null;
  }> {
    const spec = CHAIN_SPECS.find((c) => c.chainId === chainId);
    if (!spec) throw new Error("Unsupported blockchain network.");

    const current = await this.createUnifiedWallet(vaultId);
    const chain = current.chains.find((c) => c.chainId === chainId);
    const address = chain?.address || "";

    // 1. Stellar Testnet — real on-chain Friendbot
    if (chainId === "stellar") {
      try {
        const funded = await this.payfair.requestTestnetFunds(vaultId);
        const liveXlm = Number(funded.balance || 10_000);
        const liveUsd = Number((liveXlm * spec.usdRate).toFixed(2));
        await this.db.db
          .prepare(
            `UPDATE wallet_chains SET balance_native = ?, balance_usd = ? WHERE vault_id = ? AND chain_id = 'stellar'`
          )
          .run(liveXlm, liveUsd, vaultId);
        return {
          portfolio: await this.getPortfolio(vaultId),
          note: `Stellar Friendbot funded ${liveXlm.toLocaleString()} XLM on-chain ($${liveUsd.toFixed(2)}).`,
          mode: "ON_CHAIN",
          txHash: null,
        };
      } catch {
        // Fall through to sandbox fallback below
      }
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

  public async sendFromChain(
    vaultId: string,
    chainId: WalletChainId,
    input: { destination: string; amountUsd: number; memo?: string }
  ): Promise<{ portfolio: MultiWalletPortfolio; txRef: string }> {
    const spec = CHAIN_SPECS.find((c) => c.chainId === chainId);
    if (!spec) throw new Error("Unsupported blockchain network.");

    const row = await this.db.db
      .prepare(
        "SELECT balance_native, balance_usd, address FROM wallet_chains WHERE vault_id = ? AND chain_id = ?"
      )
      .get(vaultId, chainId) as
      | { balance_native: number; balance_usd: number; address: string }
      | undefined;

    if (!row || !row.address) {
      throw new Error(`Create your PayEven wallet before sending on ${spec.name}.`);
    }
    if (input.amountUsd > row.balance_usd) {
      throw new Error(
        `Insufficient ${spec.name} balance ($${row.balance_usd.toFixed(2)} available). Request Testnet tokens from the faucet first.`
      );
    }

    const nativeAmount = Number((input.amountUsd / spec.usdRate).toFixed(6));
    const txRef = `${chainId}_tx_${crypto.randomBytes(6).toString("hex")}`;

    await this.db.db
      .prepare(
        `UPDATE wallet_chains
         SET balance_native = MAX(0, balance_native - ?),
             balance_usd = MAX(0, balance_usd - ?)
         WHERE vault_id = ? AND chain_id = ?`
      )
      .run(nativeAmount, input.amountUsd, vaultId, chainId);

    return {
      portfolio: await this.getPortfolio(vaultId),
      txRef,
    };
  }
}
