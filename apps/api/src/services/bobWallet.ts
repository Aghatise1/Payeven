import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { BobChatReply, BobWalletDraft } from "@payfair/shared";
import { lookupCoinGeckoToken, type CoinGeckoTokenIntel } from "./coingeckoService.js";

const signingKey = process.env.AUTH_EMAIL_CODE_SECRET?.trim() || randomBytes(32);
const WRAPPED_ADDRESS = /\b(?:0x[a-z0-9]+|[1-9A-HJ-NP-Za-km-z]{32,44})\b/gi;
const USD_AMOUNT = /\$\s*(\d+(?:\.\d{1,2})?)(?!\d|[.,]\d)|(\d+(?:\.\d{1,2})?)\s*(?:usd|dollars?)\b/i;
const demoNgnPerUsd = 1550;

type Approval<T> = { id: string; vaultId: string; expires: number; details: T };

function seal<T>(vaultId: string, details: T): string {
  const value: Approval<T> = { id: randomUUID(), vaultId, expires: Date.now() + 10 * 60_000, details };
  const payload = Buffer.from(JSON.stringify(value)).toString("base64url");
  return payload + "." + createHmac("sha256", signingKey).update("bob-wallet:" + payload).digest("base64url");
}

export function readWalletApproval<T>(vaultId: string, token: string): Approval<T> | null {
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined) return null;
  const expected = createHmac("sha256", signingKey).update("bob-wallet:" + payload).digest();
  const actual = Buffer.from(signature, "base64url");
  if (actual.length !== expected.length || !timingSafeEqual(expected, actual)) return null;
  const value = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Approval<T>;
  return value.vaultId === vaultId && value.expires > Date.now() ? value : null;
}

function review(vaultId: string, draft: BobWalletDraft): BobChatReply {
  const amountNgn = Math.round(draft.amountUsd * (draft.kind === "send" ? draft.recipients.length : 1) * demoNgnPerUsd * 100) / 100;
  return {
    text: "Here are the details for your approval.",
    actions: [{ kind: "review_wallet", label: "Approve", draft, amountNgn,
      token: seal(vaultId, { type: "approval", draft, amountNgn }) }],
  };
}

function reviewBuy(vaultId: string, intel: CoinGeckoTokenIntel, priceUsd: number, amountUsd: number, contract = ""): BobChatReply {
  const units = amountUsd / priceUsd;
  const draft = review(vaultId, { kind: "buy", coin: intel.name, symbol: intel.symbol, network: intel.network, contract, amountUsd, units });
  const price = priceUsd.toLocaleString("en-US", { maximumSignificantDigits: 8 });
  return {
    ...draft,
    text: `$${amountUsd.toFixed(2)} is about ${units.toPrecision(6)} ${intel.symbol} at a market price of $${price} per ${intel.symbol}.
${intel.attribution} · Estimate before fees. Simulated buy preview.`,
  };
}

export async function bobWalletReply(vaultId: string, message: string, selection?: string): Promise<BobChatReply | null> {
  const reply = (text: string): BobChatReply => ({ text, actions: [] });
  if (selection) {
    const pending = readWalletApproval<{ type: string; contract: string; coinId?: string; coinName?: string }>(vaultId, selection);
    if (pending?.details.type !== "selection") return reply("That quote expired. Paste the contract again to refresh it.");
    const amount = message.trim().match(/^\$?(\d+(?:\.\d{1,2})?)\s*(?:USD|dollars?)?$/i);
    const amountUsd = Number(amount?.[1]);
    if (!(amountUsd >= 0.01 && amountUsd <= 10_000)) return reply("Enter an amount in USD between $0.01 and $10,000, such as 10.");
    const intel = await lookupCoinGeckoToken(pending.details.contract);
    if (!intel.priceUsd || (pending.details.coinId && intel.id !== pending.details.coinId)) {
      return reply("I couldn’t load a market price" + (pending.details.coinName ? " for " + pending.details.coinName : "") + ". Try again shortly.");
    }
    const contract = /^[a-z0-9-]{2,24}$/i.test(pending.details.contract) ? "" : pending.details.contract;
    return reviewBuy(vaultId, intel, intel.priceUsd, amountUsd, contract);
  }

  const addresses = [...message.matchAll(WRAPPED_ADDRESS)].map(match => match[0]);
  if (/\b(?:send|transfer)\b/i.test(message) && (addresses.length || /\bwallet addresses?\b/i.test(message))) {
    const amounts = message.match(new RegExp(USD_AMOUNT.source, "gi")) ?? [];
    const amount = amounts.length === 1 ? amounts[0].match(USD_AMOUNT) : null;
    const amountUsd = Number(amount?.[1] || amount?.[2]);
    const chainMatches = [...new Set((message.match(/\b(?:base|ethereum|polygon)\b/gi) ?? []).map(chain => chain.toLowerCase()))];
    if (chainMatches.length !== 1) return reply("Which network should I use? Include Base, Ethereum, or Polygon with the addresses.");
    if (addresses.length < 1 || addresses.length > 20 ||
        addresses.some(value => !/^0x[a-f0-9]{40}$/i.test(value) || /^0x0{40}$/i.test(value)) ||
        new Set(addresses.map(value => value.toLowerCase())).size !== addresses.length) {
      return reply("Provide 1 to 20 distinct, valid wallet addresses for that network.");
    }
    if (!(amountUsd >= 0.01 && amountUsd <= 10_000) || (addresses.length > 1 && !/\b(?:each|per (?:wallet|address|recipient))\b/i.test(message))) {
      return reply("Tell me the USD amount per address, for example: 'Send $10 each on Base,' followed by your addresses.");
    }
    return review(vaultId, { kind: "send", network: chainMatches[0], recipients: addresses, amountUsd });
  }

  const named = parseCoinIntent(message);
  if (named) {
    const { asset, intent, amountUsd } = named;
    if (intent === "declined") return reply("Understood. I’ll leave " + asset.name + " alone.");
    if (intent === "clarify") return reply("Are you looking to buy " + asset.name + ", sell it, or check its market price?");
    if (intent === "sell") return reply("You’re asking about selling " + asset.name + ". I can look up its market price. Sell orders aren’t available in this chat.");
    if (intent === "research") {
      const intel = await lookupCoinGeckoToken(asset.symbol);
      if (!intel.priceUsd) {
        return reply("You’re asking about the timing for " + asset.name + ". Market pricing is unavailable right now, so I can’t assess the current trend.");
      }
      const price = intel.priceUsd.toLocaleString("en-US", { maximumSignificantDigits: 8 });
      const change = intel.change24hPct;
      const context = change === null ? "24-hour change is unavailable."
        : "It’s " + (change > 0 ? "up " : change < 0 ? "down " : "unchanged at ") + Math.abs(change).toFixed(2) + "% over 24 hours.";
      return reply(asset.name + " is at USD $" + price + ". " + context +
        "\nA one-day move alone is too short to judge an entry. Consider the longer-term trend, fees, and how much downside you can tolerate.\n" + intel.attribution + ".");
    }
    if (amountUsd !== null) {
      const intel = await lookupCoinGeckoToken(asset.symbol);
      if (!intel.priceUsd) return reply("I understood that you want to buy " + asset.name + " for $" + amountUsd.toFixed(2) + ". Market pricing is unavailable, so I couldn’t prepare a quote. Try again shortly.");
      return reviewBuy(vaultId, intel, intel.priceUsd, amountUsd);
    }
    return {
      text: "Would you like to buy " + asset.name + " (" + asset.symbol + ")?",
      actions: [{ kind: "buy_coin", label: "Buy " + asset.symbol, contract: "",
        token: seal(vaultId, { type: "selection", contract: asset.symbol, coinName: asset.name }) }],
    };
  }

  if (addresses.length !== 1 || /\b(?:don.t|never|do not|not buy|don’t)\b/i.test(message)) return null;
  const address = addresses[0];
  if (/^0x/i.test(address) && !/^0x[a-f0-9]{40}$/i.test(address)) return reply("That contract address is incomplete or invalid.");
  if (message.trim() !== address && !/\b(?:coin|token|contract|mint|buy|price|base|ethereum|polygon|solana)\b/i.test(message)) return null;
  const chain = message.match(/\b(ethereum|base|polygon|solana)\b/i)?.[1]?.toLowerCase();
  const contract = chain ? (chain === "polygon" ? "polygon-pos" : chain) + ":" + address : address;
  const intel = await lookupCoinGeckoToken(contract);
  if (!intel.priceUsd) {
    return reply("I couldn’t verify a priced token for that address on CoinGecko. Check the address and include its network.");
  }
  return {
    text: [intel.name + " (" + intel.symbol + ") · " + intel.network,
      "USD $" + intel.priceUsd.toLocaleString("en-US", { maximumSignificantDigits: 8 }) + " · " + intel.attribution,
      "Would you like to buy it?"].join("\n"),
    actions: [{ kind: "buy_coin", label: "Buy " + intel.symbol, contract,
      token: seal(vaultId, { type: "selection", contract, coinId: intel.id }) }],
  };
}

const coinAliases = [
  ["bitcoin|btc", "Bitcoin", "BTC"], ["ethereum|eth", "Ethereum", "ETH"],
  ["solana|sol", "Solana", "SOL"], ["stellar|xlm", "Stellar", "XLM"],
  ["polygon|pol", "Polygon", "POL"], ["usdc", "USD Coin", "USDC"],
  ["bonk", "Bonk", "BONK"], ["toncoin|ton", "Toncoin", "TON"], ["sui", "Sui", "SUI"],
] as const;

function parseCoinIntent(message: string) {
  const clauses = message.split(/[!?;\n]+|\.(?=\s|$)/);
  for (const clause of clauses) {
    const buy = /\b(?:buy(?:ing)?|purchase(?:d|s)?|purchasing)\b/i.test(clause);
    const sell = /\b(?:sell(?:ing)?|sold)\b/i.test(clause);
    if (!buy && !sell) continue;
    const coins = coinAliases.filter(([aliases]) => new RegExp("\\b(?:" + aliases + ")\\b", "i").test(clause));
    if (coins.length !== 1) continue;
    const [, name, symbol] = coins[0];
    const asset = { name, symbol };
    const research = /\b(?:should|worth (?:buying|selling|it)|good time|bad time|wise|opinion|advise|recommend|right time|when (?:can|to|would)|what (?:do you think|if|happens|is)|why|how (?:can|to|do|does)|pros and cons|thinking about|considering)\b/i.test(clause);
    if (research) return { asset, intent: "research", amountUsd: null } as const;
    if (/\b(?:when|once|if)\b.+\b(?:hits|reaches|drops|rises|falls|goes)\b/i.test(clause)) continue;
    if (/\b(?:don['’]t|do not|not|never|avoid|without|cancel|stop)\b/i.test(clause)) return { asset, intent: "declined", amountUsd: null } as const;
    if (/\b(?:did|yesterday|purchased|sold|you said|they said|article|example|he wants|she wants|they want)\b/i.test(clause)) continue;
    if (buy && sell) return { asset, intent: "clarify", amountUsd: null } as const;
    if (sell) return { asset, intent: "sell", amountUsd: null } as const;
    const amounts = clause.match(new RegExp(USD_AMOUNT.source, "gi")) ?? [];
    const amount = amounts.length === 1 ? amounts[0].match(USD_AMOUNT) : null;
    const dollars = Number(amount?.[1] || amount?.[2]);
    return { asset, intent: "buy", amountUsd: dollars >= 0.01 && dollars <= 10_000 ? dollars : null } as const;
  }
  return null;
}
