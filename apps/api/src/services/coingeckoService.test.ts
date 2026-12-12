import assert from "node:assert/strict";
import { test } from "node:test";
import { bobWalletReply } from "./bobWallet.js";
import { lookupCoinGeckoToken } from "./coingeckoService.js";

test("honours CoinGecko retry-after across lookups and resumes after the cooldown", async (t) => {
  t.mock.method(Date, "now", () => clock);
  let clock = 100_000;
  let requestCount = 0;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.includes("frankfurter.dev")) return Response.json({base:"USD",quote:"NGN",rate:1550,date:new Date().toISOString().slice(0,10)});
    if (url.includes("coinmarketcap.com")) return new Response(null, { status: 503 });
    requestCount += 1;
    return requestCount === 1
      ? new Response(null, { status: 429, headers: { "retry-after": "10" } })
      : Response.json({ ethereum: { usd: 3200 } });
  });

  const names = ["COINGECKO_PRO_API_KEY", "COINGECKO_DEMO_API_KEY", "COINGECKO_API_KEY"];
  const original = names.map(name => process.env[name]);
  for (const name of names) delete process.env[name];
  try {
    assert.equal((await lookupCoinGeckoToken("BTC")).priceUsd, null);
    assert.equal((await lookupCoinGeckoToken("ETH")).priceUsd, null);
    assert.equal(requestCount, 1);
    clock += 10_000;
    assert.equal((await lookupCoinGeckoToken("ETH")).priceUsd, 3200);
    assert.equal(requestCount, 2);
  } finally {
    names.forEach((name, index) => {
      const value = original[index];
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    });
  }
});

test("quotes and attributes a simulated $10 buy with CoinMarketCap when CoinGecko is unavailable", async (t) => {
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.includes("frankfurter.dev")) return Response.json({base:"USD",quote:"NGN",rate:1550,date:new Date().toISOString().slice(0,10)});
    if (url.includes("coingecko.com")) return new Response(null, { status: 503 });
    assert.match(url, /coinmarketcap\.com\/public-api\/v2\/simple\/price\?id=1&convert=USD$/);
    return Response.json({
      status: { error_code: "0" },
      data: [{ id: 1, quotes: [{ symbol: "USD", price: 50_000 }] }],
    });
  });
  const reply = await bobWalletReply("test-vault", "I want to buy $10 worth of Bitcoin");
  assert.match(reply?.text ?? "", /0\.000200000 BTC.*\$50,000 per BTC/);
  assert.match(reply?.text ?? "", /CoinMarketCap.*Simulated buy preview/);
  const action = reply?.actions[0];
  assert.equal(action?.kind, "review_wallet");
  if (action?.kind !== "review_wallet" || action.draft.kind !== "buy") assert.fail("Expected a buy preview");
  assert.equal(action.draft.units, 0.0002);
  assert.equal(action.draft.amountUsd, 10);
});
