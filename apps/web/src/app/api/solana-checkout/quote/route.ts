export async function GET() {
  const apiBase = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000").replace(/\/+$/, "");
  try {
    const response = await fetch(apiBase + "/api/market/coingecko/lookup?q=solana", {
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
    if (response.ok) {
      const market = await response.json();
      const fromCoinGecko = market.source === "coingecko_pro" || market.source === "coingecko_public";
      if (market.id === "solana" && fromCoinGecko &&
          typeof market.priceUsd === "number" && Number.isFinite(market.priceUsd) && market.priceUsd > 0) {
        return Response.json({ priceUsd: market.priceUsd, fetchedAt: market.fetchedAt }, {
          headers: { "Cache-Control": "no-store" },
        });
      }
    }
  } catch {
    // Render startup or an upstream error can make the quote temporarily unavailable.
  }
  return Response.json({ error: "CoinGecko pricing is unavailable. Try again shortly." }, {
    status: 503,
    headers: { "Cache-Control": "no-store" },
  });
}
