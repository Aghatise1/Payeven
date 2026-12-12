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
  source: "coingecko_pro" | "coingecko_public" | "coinmarketcap_public" | "fallback";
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
  usdt: { id: "tether", symbol: "USDT", name: "Tether", network: "Multi-Chain" },
  usdc: { id: "usd-coin", symbol: "USDC", name: "USD Coin", network: "Multi-Chain" },
  bonk: { id: "bonk", symbol: "BONK", name: "Bonk", network: "Solana Mainnet" },
  jup: { id: "jupiter-exchange-solana", symbol: "JUP", name: "Jupiter", network: "Solana Mainnet" },
  wif: { id: "dogwifcoin", symbol: "WIF", name: "dogwifhat", network: "Solana Mainnet" },
  pyth: { id: "pyth-network", symbol: "PYTH", name: "Pyth Network", network: "Solana Mainnet" },
};

const publicApi = "https://api.coingecko.com/api/v3";
type CoinGeckoSource = "coingecko_pro" | "coingecko_public";

const providerCooldowns = new Map<string, number>();
const DEFAULT_RATE_LIMIT_WAIT_MS = 60_000;

function retryAt(header: string | null, now: number): number {
  if (header === null) return now + DEFAULT_RATE_LIMIT_WAIT_MS;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds > 0) return now + seconds * 1000;
  const date = Date.parse(header);
  return Number.isFinite(date) && date > now ? date : now + DEFAULT_RATE_LIMIT_WAIT_MS;
}

async function requestCoinGecko<T>(endpoint: string): Promise<{ data: T; source: CoinGeckoSource } | null> {
  const pro = process.env.COINGECKO_PRO_API_KEY?.trim();
  const demo = (process.env.COINGECKO_DEMO_API_KEY || process.env.COINGECKO_API_KEY)?.trim();
  const providers = [
    ...(pro ? [{ url: "https://pro-api.coingecko.com/api/v3", key: ["x-cg-pro-api-key", pro], source: "coingecko_pro" as const }] : []),
    ...(demo ? [{ url: publicApi, key: ["x-cg-demo-api-key", demo], source: "coingecko_public" as const }] : []),
    { url: publicApi, key: null, source: "coingecko_public" as const },
  ];
  for (const provider of providers) {
    const providerId = provider.key?.[0] ?? "public";
    if ((providerCooldowns.get(providerId) ?? 0) > Date.now()) continue;
    const headers = new Headers({ accept: "application/json" });
    if (provider.key) headers.set(provider.key[0], provider.key[1]);
    try {
      const response = await fetch(provider.url + endpoint, { headers, signal: AbortSignal.timeout(4_000) });
      if (response.ok) return { data: await response.json() as T, source: provider.source };
      if (response.status === 404) return null;
      if (response.status === 429) {
        providerCooldowns.set(providerId, retryAt(response.headers.get("retry-after"), Date.now()));
        // A demo key still uses the public host. Avoid an immediate keyless retry on that host.
        if (providerId === "x-cg-demo-api-key") {
          providerCooldowns.set("public", Math.max(providerCooldowns.get("public") ?? 0, providerCooldowns.get(providerId)!));
        }
      }
      console.warn("[CoinGecko] Request failed", provider.key?.[0] ?? "public", response.status);
    } catch (error) {
      console.warn("[CoinGecko] Connection failed", provider.key?.[0] ?? "public", error instanceof Error ? error.name : "UnknownError");
    }
  }
  return null;
}

const coinMarketCapIds = new Map([
  ["bitcoin", 1], ["ethereum", 1027], ["solana", 5426], ["stellar", 512], ["usd-coin", 3408], ["tether", 825],
]);

async function lookupCoinMarketCapPrice(coinId: string): Promise<number | undefined> {
  const id = coinMarketCapIds.get(coinId);
  const provider = "coinmarketcap_public";
  if (!id || (providerCooldowns.get(provider) ?? 0) > Date.now()) return;
  try {
    const response = await fetch(`https://pro-api.coinmarketcap.com/public-api/v2/simple/price?id=${id}&convert=USD`, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(4_000),
    });
    if (response.status === 429) providerCooldowns.set(provider, retryAt(response.headers.get("retry-after"), Date.now()));
    if (!response.ok) return;
    const data = await response.json() as {
      status?: { error_code?: string | number };
      data?: Array<{ id: number; quotes: Array<{ symbol: string; price: number }> }>;
    };
    if (String(data.status?.error_code) !== "0") return;
    const price = data.data?.find(asset => asset.id === id)?.quotes?.find(quote => quote.symbol === "USD")?.price;
    if (typeof price === "number" && Number.isFinite(price) && price > 0) return price;
  } catch {
    return;
  }
}

const marketFields = "vs_currencies=usd&include_market_cap=true&include_24hr_vol=true&include_24hr_change=true";
const networks = { ethereum: "Ethereum", base: "Base", "polygon-pos": "Polygon", solana: "Solana" };

type MarketPrice = { usd?: number; usd_market_cap?: number; usd_24h_vol?: number; usd_24h_change?: number };
type ContractCoin = { id: string; symbol: string; name: string; market_data?: {
  current_price?: { usd?: number }; market_cap?: { usd?: number }; total_volume?: { usd?: number };
  price_change_percentage_24h?: number;
} };

const recent = new Map<string, { expires: number; promise: Promise<CoinGeckoTokenIntel> }>();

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
      ? "24h change unavailable"
      : change24hPct >= 3
        ? `up ${change24hPct.toFixed(2)}% in 24h`
        : change24hPct <= -3
          ? `down ${Math.abs(change24hPct).toFixed(2)}% in 24h`
          : `${change24hPct >= 0 ? "+" : ""}${change24hPct.toFixed(2)}% in 24h`;
  const liq = volume24hUsd === null ? "" :
    volume24hUsd && volume24hUsd > 10_000_000
      ? "High mainnet liquidity."
      : volume24hUsd && volume24hUsd > 500_000
        ? "Moderate mainnet liquidity."
        : "Low/unverified liquidity — double-check before transacting.";
  return `${name} (${symbol}) trades at $${priceUsd < 0.01 ? priceUsd.toPrecision(4) : priceUsd.toLocaleString("en-US", { maximumFractionDigits: 4 })} on mainnet (${dir}). ${liq}`.trim();
}

export function lookupCoinGeckoToken(rawQuery: string): Promise<CoinGeckoTokenIntel> {
  const query = rawQuery.trim();
  const key = /^[a-z0-9-]+$/i.test(query) && query.length < 32 ? query.toLowerCase() : query;
  const cached = recent.get(key);
  if (cached && cached.expires > Date.now()) return cached.promise;
  if (recent.size >= 256) recent.delete(recent.keys().next().value!);
  const promise = resolveToken(query);
  recent.set(key, { expires: Date.now() + 45_000, promise });
  void promise.then(result => {
    if (result.source === "fallback" && recent.get(key)?.promise === promise) recent.delete(key);
  });
  return promise;
}

async function resolveToken(query: string): Promise<CoinGeckoTokenIntel> {
  const key = query.toLowerCase();
  const fetchedAt = new Date().toISOString();

  let identity = KNOWN_IDS[key] || { id: key, symbol: query.toUpperCase().slice(0, 8), name: query, network: "" };
  let price: MarketPrice | undefined;
  let source: CoinGeckoTokenIntel["source"] = "fallback";
  const contract = query.match(/^(?:(ethereum|base|polygon-pos|solana):)?(0x[a-f0-9]{40}|[1-9A-HJ-NP-Za-km-z]{32,44})$/i);
  if (contract) {
    const [, chain, address] = contract;
    const chains = chain ? [chain.toLowerCase()] : address.toLowerCase().startsWith("0x") ? ["ethereum", "base", "polygon-pos"] : ["solana"];
    const results = await Promise.all(chains.map(async network => ({
      network,
      result: await requestCoinGecko<ContractCoin>(`/coins/${network}/contract/${encodeURIComponent(network === "solana" ? address : address.toLowerCase())}`),
    })));
    const matches = results.filter(({ result }) => result?.data?.id && result.data.symbol && result.data.name);
    if (matches.length === 1) {
      const { network, result } = matches[0];
      const coin = result!.data;
      identity = { id: coin.id, name: coin.name, symbol: coin.symbol.toUpperCase(), network: networks[network as keyof typeof networks] };
      price = { usd: coin.market_data?.current_price?.usd, usd_market_cap: coin.market_data?.market_cap?.usd,
        usd_24h_change: coin.market_data?.price_change_percentage_24h, usd_24h_vol: coin.market_data?.total_volume?.usd };
      source = result!.source;
    }
    if (matches.length > 1) identity.name = "This address matches multiple networks";
  } else {
    if (!KNOWN_IDS[key]) {
      const result = await requestCoinGecko<{ coins?: Array<{ id: string; name: string; symbol: string }> }>(`/search?query=${encodeURIComponent(query)}`);
      const coin = result?.data.coins?.find(c => [c.id, c.name, c.symbol].some(value => value.toLowerCase() === key));
      if (coin) identity = { ...coin, symbol: coin.symbol.toUpperCase(), network: "" };
    }
    const result = await requestCoinGecko<Record<string, MarketPrice>>(`/simple/price?ids=${encodeURIComponent(identity.id)}&${marketFields}`);
    price = result?.data[identity.id];
    if (result && price?.usd && Number.isFinite(price.usd) && price.usd > 0) {
      source = result.source;
    } else if (Object.hasOwn(KNOWN_IDS, key)) {
      const fallbackUsd = await lookupCoinMarketCapPrice(identity.id);
      if (fallbackUsd !== undefined) {
        source = "coinmarketcap_public";
        price = { usd: fallbackUsd };
      }
    }
  }
  const priceUsd = typeof price?.usd === "number" && Number.isFinite(price.usd) && price.usd > 0 ? price.usd : null;
  const change24hPct = price?.usd_24h_change ?? null;
  const volume24hUsd = price?.usd_24h_vol ?? null;
  const attribution = source === "coinmarketcap_public" ? "Market data by CoinMarketCap" : "Market data by CoinGecko";
  const attributionUrl = source === "coinmarketcap_public" ? "https://coinmarketcap.com/" : "https://www.coingecko.com";
  return { ...identity, query, source, fetchedAt, priceUsd, change24hPct, volume24hUsd,
    marketCapUsd: price?.usd_market_cap ?? null, attribution, attributionUrl,
    summary: summarizeMarket(identity.name, identity.symbol, priceUsd, change24hPct, volume24hUsd) };
}
