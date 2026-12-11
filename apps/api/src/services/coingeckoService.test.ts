import assert from "node:assert/strict";
import { test } from "node:test";
import { lookupCoinGeckoToken } from "./coingeckoService.js";

test("honours CoinGecko retry-after across lookups and resumes after the cooldown", async (t) => {
  t.mock.method(Date, "now", () => clock);
  let clock = 100_000;
  let requestCount = 0;
  t.mock.method(globalThis, "fetch", async () => {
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
