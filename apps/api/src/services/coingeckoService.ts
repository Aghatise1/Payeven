export interface CoinGeckoTokenIntel {
  query: string;
  id: string;
  symbol: string;
  name: string;
  network: string;
  priceUsd: number | null;
  change24hPct: number | null;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
  summary: string;
  source: "coingecko_pro" | "coingecko_public" | "fallback";
  attribution: string;
  attributionUrl: string;
  fetchedAt: string;
}

const KNOWN_IDS: Record<string, { id: string; symbol: string; name: string; network: string }> = {
  sol: { id: "solana", symbol: "SOL", name: "Solana", network: "Solana Mainnet" },
  solana: { id: "solana", symbol: "SOL", name: "Solana", network: "Solana Mainnet" },
  btc: { id: "bitcoin", symbol: "BTC", name: "Bitcoin", network: "Bitcoin Mainnet" },
  bitcoin: { id: "bitcoin", symbol: "BTC", name: "Bitcoin", network: "Bitcoin Mainnet" },
  xlm: { id: "stellar", symbol: "XLM", name: "Stellar Lumens", network: "Stellar Mainnet" },
  stellar: { id: "stellar", symbol: "XLM", name: "Stellar Lumens", network: "Stellar Mainnet" },
  eth: { id: "ethereum", symbol: "ETH", name: "Ethereum", network: "Ethereum / Base Mainnet" },
  ethereum: { id: "ethereum", symbol: "ETH", name: "Ethereum", network: "Ethereum Mainnet" },
  base: { id: "ethereum", symbol: "ETH", name: "Ethereum (Base)", network: "Base Mainnet" },
  pol: { id: "polygon-ecosystem-token", symbol: "POL", name: "Polygon", network: "Polygon Mainnet" },
  polygon: { id: "polygon-ecosystem-token", symbol: "POL", name: "Polygon", network: "Polygon Mainnet" },
  ton: { id: "the-open-network", symbol: "TON", name: "Toncoin", network: "TON Mainnet" },
  sui: { id: "sui", symbol: "SUI", name: "Sui", network: "Sui Mainnet" },
  usdc: { id: "usd-coin", symbol: "USDC", name: "USD Coin", network: "Multi-Chain" },
  bonk: { id: "bonk", symbol: "BONK", name: "Bonk", network: "Solana Mainnet" },
  jup: { id: "jupiter-exchange-solana", symbol: "JUP", name: "Jupiter", network: "Solana Mainnet" },
  wif: { id: "dogwifcoin", symbol: "WIF", name: "dogwifhat", network: "Solana Mainnet" },
  pyth: { id: "pyth-network", symbol: "PYTH", name: "Pyth Network", network: "Solana Mainnet" },
};

function buildHeaders(): { baseUrl: string; headers: Record<string, string>; source: "coingecko_pro" | "coingecko_public" } {
  const proKey = process.env.COINGECKO_PRO_API_KEY?.trim();
  const demoKey = process.env.COINGECKO_API_KEY?.trim();
  if (proKey) {
    return {
      baseUrl: "https://pro-api.coingecko.com/api/v3",
      headers: { accept: "application/json", "x-cg-pro-api-key": proKey },
      source: "coingecko_pro",
    };
  }
  if (demoKey) {
    return {
      baseUrl: "https://api.coingecko.com/api/v3",
      headers: { accept: "application/json", "x-cg-demo-api-key": demoKey },
      source: "coingecko_public",
    };
  }
  return {
    baseUrl: "https://api.coingecko.com/api/v3",
    headers: { accept: "application/json" },
    source: "coingecko_public",
  };
}

function summarizeMarket(
  name: string,
  symbol: string,
  priceUsd: number | null,
  change24hPct: number | null,
  volume24hUsd: number | null
): string {
  if (priceUsd === null) {
    return `${name} (${symbol}) market pricing is temporarily unavailable. Verify the asset carefully before sending.`;
  }
  const dir =
    change24hPct === null
      ? "steady"
      : change24hPct >= 3
        ? `up ${change24hPct.toFixed(2)}% in 24h`
        : change24hPct <= -3
          ? `down ${Math.abs(change24hPct).toFixed(2)}% in 24h`
          : `${change24hPct >= 0 ? "+" : ""}${change24hPct.toFixed(2)}% in 24h`;
  const liq =
    volume24hUsd && volume24hUsd > 10_000_000
      ? "High mainnet liquidity."
      : volume24hUsd && volume24hUsd > 500_000
        ? "Moderate mainnet liquidity."
        : "Low/unverified liquidity — double-check before transacting.";
  return `${name} (${symbol}) trades at $${priceUsd < 0.01 ? priceUsd.toPrecision(4) : priceUsd.toLocaleString("en-US", { maximumFractionDigits: 4 })} on mainnet (${dir}). ${liq}`;
}

/**
 * Looks up live mainnet token pricing, 24h change, market cap & liquidity via CoinGecko.
 * Supports common symbols (SOL, XLM, ETH, POL, BONK, JUP, WIF, USDC, SUI, TON)
 * as well as Solana SPL mint addresses (32-44 base58 chars).
 */
export async function lookupCoinGeckoToken(rawQuery: string): Promise<CoinGeckoTokenIntel> {
  const query = rawQuery.trim();
  const key = query.toLowerCase();
  const { baseUrl, headers, source } = buildHeaders();
  const fetchedAt = new Date().toISOString();

  // Check if query looks like a Solana SPL mint address (32-44 base58 chars)
  const isSolanaMint = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(query);

  try {
    if (isSolanaMint) {
      const url = `${baseUrl}/simple/token_price/solana?contract_addresses=${encodeURIComponent(query)}&vs_currencies=usd&include_market_cap=true&include_24hr_vol=true&include_24hr_change=true`;
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(8_000) });
      if (res.ok) {
        const json = (await res.json()) as Record<
          string,
          { usd?: number; usd_24h_change?: number; usd_market_cap?: number; usd_24h_vol?: number }
        >;
        const entry = json[query] || json[key];
        if (entry && typeof entry.usd === "number") {
          return {
            query,
            id: query,
            symbol: "SPL",
            name: `Solana Token (${query.slice(0, 6)}…${query.slice(-4)})`,
            network: "Solana Mainnet",
            priceUsd: entry.usd,
            change24hPct: entry.usd_24h_change ?? null,
            marketCapUsd: entry.usd_market_cap ?? null,
            volume24hUsd: entry.usd_24h_vol ?? null,
            summary: summarizeMarket(
              `Solana SPL (${query.slice(0, 6)}…)`,
              "SPL",
              entry.usd,
              entry.usd_24h_change ?? null,
              entry.usd_24h_vol ?? null
            ),
            source,
            attribution: "Market data by CoinGecko",
            attributionUrl: "https://www.coingecko.com",
            fetchedAt,
          };
        }
      }
    }

    let resolved = KNOWN_IDS[key];
    if (!resolved) {
      // Search CoinGecko coins index for any long-tail token name or ticker
      const searchRes = await fetch(
        `${baseUrl}/search?query=${encodeURIComponent(query)}`,
        { headers, signal: AbortSignal.timeout(8_000) }
      );
      if (searchRes.ok) {
        const searchJson = (await searchRes.json()) as {
          coins?: Array<{ id: string; name: string; symbol: string }>;
        };
        const top = searchJson.coins?.[0];
        if (top) {
          resolved = {
            id: top.id,
            symbol: top.symbol.toUpperCase(),
            name: top.name,
            network: "Mainnet",
          };
        }
      }
    }

    if (resolved) {
      const priceUrl = `${baseUrl}/simple/price?ids=${encodeURIComponent(resolved.id)}&vs_currencies=usd&include_market_cap=true&include_24hr_vol=true&include_24hr_change=true`;
      const res = await fetch(priceUrl, { headers, signal: AbortSignal.timeout(8_000) });
      if (res.ok) {
        const data = (await res.json()) as Record<
          string,
          { usd?: number; usd_24h_change?: number; usd_market_cap?: number; usd_24h_vol?: number }
        >;
        const entry = data[resolved.id];
        if (entry && typeof entry.usd === "number") {
          return {
            query,
            id: resolved.id,
            symbol: resolved.symbol,
            name: resolved.name,
            network: resolved.network,
            priceUsd: entry.usd,
            change24hPct: entry.usd_24h_change ?? null,
            marketCapUsd: entry.usd_market_cap ?? null,
            volume24hUsd: entry.usd_24h_vol ?? null,
            summary: summarizeMarket(
              resolved.name,
              resolved.symbol,
              entry.usd,
              entry.usd_24h_change ?? null,
              entry.usd_24h_vol ?? null
            ),
            source,
            attribution: "Market data by CoinGecko",
            attributionUrl: "https://www.coingecko.com",
            fetchedAt,
          };
        }
      }
    }
  } catch {
    // Graceful fallback below
  }

  const fallbackMeta = KNOWN_IDS[key] || {
    id: key,
    symbol: query.toUpperCase().slice(0, 8),
    name: query,
    network: "Mainnet",
  };
  return {
    query,
    id: fallbackMeta.id,
    symbol: fallbackMeta.symbol,
    name: fallbackMeta.name,
    network: fallbackMeta.network,
    priceUsd: null,
    change24hPct: null,
    marketCapUsd: null,
    volume24hUsd: null,
    summary: summarizeMarket(fallbackMeta.name, fallbackMeta.symbol, null, null, null),
    source: "fallback",
    attribution: "Market data by CoinGecko",
    attributionUrl: "https://www.coingecko.com",
    fetchedAt,
  };
}
