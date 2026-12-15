import { normalizeBobQuestion } from "./bobQuestions.js";
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { BobChatReply, BobWalletDraft } from "@payfair/shared";
import { lookupCoinGeckoToken, type CoinGeckoTokenIntel } from "./coingeckoService.js";

const signingKey = process.env.AUTH_EMAIL_CODE_SECRET?.trim() || randomBytes(32);
const WRAPPED_ADDRESS = /\b(?:0x[a-z0-9]+|[1-9A-HJ-NP-Za-km-z]{32,44})\b/gi;
const USD_AMOUNT = /\$\s*(\d+(?:\.\d{1,2})?)(?!\d|[.,]\d)|(\d+(?:\.\d{1,2})?)\s*(?:usd|dollars?)\b/i;
import { getRate, rateLabel, unavailable, type FxRate } from "./naira.js";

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

async function review(vaultId: string, draft: BobWalletDraft, rate?:FxRate): Promise<BobChatReply> {
  const crypto = draft.kind==="buy" && draft.funding;
  const fx = crypto ? null : rate ?? await getRate();
  if (!crypto && !fx) return {text:unavailable, actions:[]};
  const amountNgn = !fx ? 0 : Math.round(draft.amountUsd * (draft.kind === "send" ? draft.recipients.length : 1) * fx.rate * 100) / 100;
  return {
    text: fx ? rateLabel(fx) : "",
    actions: [{ kind: "review_wallet", label: "Approve", draft, amountNgn,
      token: seal(vaultId, { type: "approval", draft, amountNgn }) }],
  };
}

async function reviewBuy(vaultId: string, intel: CoinGeckoTokenIntel, priceUsd: number, amountUsd: number, contract = "", funding?: {symbol: string; units: number}, exactUnits?: number, rate?:FxRate): Promise<BobChatReply> {
  const units = exactUnits ?? amountUsd / priceUsd;
  const draft = await review(vaultId, { kind: "buy", coin: intel.name, symbol: intel.symbol, network: intel.network, contract, amountUsd, units, funding }, rate);
  if (!draft.actions.length) return draft;
  const price = priceUsd.toLocaleString("en-US", { maximumSignificantDigits: 8 });
  return {
    ...draft,
    text: `$${amountUsd.toFixed(2)} is about ${units.toPrecision(6)} ${intel.symbol} at a market price of $${price} per ${intel.symbol}.
${intel.attribution} · Estimate before fees. Simulated buy preview.${draft.text ? " "+draft.text : ""}`,
  };
}

const spendPattern = /^(?:\$\s*|₦\s*)?(\d+(?:\.\d{1,9})?)\s*([a-z]+)?$/i;

async function quoteSpend(vaultId: string, raw: string, target: string, coinId?: string): Promise<BobChatReply> {
  const error = (text: string): BobChatReply => ({text, actions: []});
  const input = raw.trim().replace(/^(?:use|spend|with)\s+/i, "").replace(/^(?:₦|NGN\s*)([\d,.]+)$/i, "$1 NGN")
    .replace(/^(\d{1,3}(?:,\d{3})+)(?=\.|\s|$)/, v => v.replaceAll(",", ""));
  const match = input.match(spendPattern);
  const units = Number(match?.[1]);
  const currency = (match?.[2] || "USD").toUpperCase();
  const naira = ["NGN","NAIRA"].includes(currency);
  const fiat = naira || ["USD","DOLLAR","DOLLARS"].includes(currency);
  if (!match || !(units > 0) || (input.startsWith("$") && match[2] && currency !== "USD") ||
      (fiat && (match[1].split(".")[1]?.length ?? 0) > 2)) {
    return error("Enter a positive amount like 10, $10, ₦15,500, 10 USDC or 0.2 SOL.");
  }
  const source = coinAliases.find(([aliases]) => new RegExp("^(?:" + aliases + ")$", "i").test(currency));
  if (!fiat && !source) return error("That payment asset isn’t supported. Try USD, NGN, USDC, USDT or SOL.");
  const intel = await lookupCoinGeckoToken(target);
  if (!intel.priceUsd || (coinId && intel.id !== coinId)) return error("I couldn’t verify this price. Try again shortly.");
  const fx = naira ? await getRate() : undefined;
  if (naira && !fx) return error(unavailable);
  let usd = fx ? units / fx.rate : units;
  let funding;
  let note = "";
  if (source) {
    if (source[2] === intel.symbol.toUpperCase()) return error("Choose a different payment asset or enter a dollar amount like $10.");
    const payment = await lookupCoinGeckoToken(source[2]);
    if (!payment.priceUsd) return error("I couldn’t verify the " + source[2] + " price. Try again shortly.");
    usd = units * payment.priceUsd;
    funding = {symbol: source[2], units};
    note = "Spend " + units + " " + source[2] + " from your simulated holdings. " + payment.attribution + ". ";
  }
  if (fx && usd < 0.01) return error("Enter at least ₦"+(Math.ceil(fx.rate)/100).toFixed(2)+".");
  if (!(usd >= 0.01 && usd <= 10000)) return error("Enter an amount worth $0.01 to $10,000.");
  const result = await reviewBuy(vaultId, intel, intel.priceUsd, usd, /^[a-z0-9-]{2,24}$/i.test(target) ? "" : target, funding, undefined, fx ?? undefined);
  return {...result, text: note + result.text};
}

export async function bobWalletReply(vaultId: string, message: string, selection?: string): Promise<BobChatReply | null> {
  const reply = (text: string): BobChatReply => ({ text, actions: [] });
  message = normalizeBobQuestion(message);
  if (/\b(?:if|when|once)\b/i.test(message) && /\b(?:hits|reaches|drops|below|above|rises|falls|goes|alert|notify)\b/i.test(message)) return null;
  if (/\b(?:don't|do not|not|avoid|cancel|stop|never|no wan|without)\b/i.test(message) && /\b(?:send|transfer|buy|sell)\b/i.test(message)) {
    const target = parseCoinIntent(message)?.asset.name;
    return reply(target ? "Understood. I’ll leave " + target + " alone." : "Understood. I haven’t prepared a transaction.");
  }
  if (selection) {
    const pending = readWalletApproval<{ type: string; contract: string; coinId?: string; coinName?: string }>(vaultId, selection);
    if (pending?.details.type !== "selection") return reply("That quote expired. Paste the contract again to refresh it.");
    return quoteSpend(vaultId, message, pending.details.contract, pending.details.coinId);
  }

  if (/\b(?:naira|ngn)\b/i.test(message) && /(?:\b(?:usd|dollars?)\b|\$)/i.test(message) &&
      !/\b(?:buy|sell|send|pay|transfer|schedule)\b/i.test(message) && !/\d/.test(message)) {
    const fx = await getRate();
    return reply(fx ? rateLabel(fx) : unavailable);
  }

  const conversion = message.trim().match(/^(?:(?:how much is|what is|what's|convert)\s+)?(₦|\$|ngn|usd)?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\s*(naira|ngn|dollars?|usd)?\s+(?:to|in)\s+(naira|ngn|usd|dollars?)[?.!]?$/i);
  if (conversion && Boolean(conversion[1]) !== Boolean(conversion[4])) {
    const isNaira = (v:string)=>/^(naira|ngn|₦)$/i.test(v);
    const fromNgn = isNaira(conversion[1] || conversion[4]);
    if (fromNgn !== isNaira(conversion[5])) {
      const fx = await getRate();
      if(!fx) return reply(unavailable);
      const value = Number(conversion[2].replaceAll(",","")+"."+(conversion[3]||"0"));
      const converted = fromNgn ? value / fx.rate : value * fx.rate;
      return reply((fromNgn?"$":"₦")+converted.toLocaleString("en-NG",{minimumFractionDigits:2,maximumFractionDigits:2})+" · "+rateLabel(fx));
    }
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

  // A quantity of stablecoins is distinct from a dollar budget.
  const quantity = message.trim().match(/^(?:please[, ]+)?(?:i (?:want|would like) to )?buy\s+(\d+(?:\.\d{1,9})?)\s+(usdt|usdc)[!.?]?$/i);
  if (quantity) {
    const intel = await lookupCoinGeckoToken(quantity[2]);
    if (!intel.priceUsd) return reply("I couldn’t verify the price. Try again shortly.");
    const units = Number(quantity[1]);
    const usd = units * intel.priceUsd;
    if (!(usd >= 0.01 && usd <= 10000)) return reply("Enter an amount worth $0.01 to $10,000.");
    return reviewBuy(vaultId, intel, intel.priceUsd, usd, "", undefined, units);
  }

  // Keep source and destination separate before looking for a single named asset.
  const direct = message.trim().match(/^(?:please[, ]+)?(?:i (?:want|would like) to )?buy\s+([a-z]+)\s+(?:with|for|using)\s+([₦$]?\s*[\d,.]+\s*[a-z]*)[!?]?$/i);
  const worth = message.trim().match(/^(?:please[, ]+)?(?:i (?:want|would like) to )?buy\s+([₦$]?\s*[\d,.]+\s*(?:usdt|usdc|ngn|usd|naira|sol|eth|btc)?)\s+(?:worth of |of )?([a-z]+)[!?]?$/i);
  if (direct || worth) {
    const target = direct?.[1] ?? worth![2];
    const raw = direct?.[2] ?? worth![1];
    const match = coinAliases.find(([aliases]) => new RegExp("^(?:" + aliases + ")$", "i").test(target));
    if (match && (direct || /[a-z₦$]/i.test(raw))) return quoteSpend(vaultId, raw, match[2]);
  }
  const funded = message.match(/^(?:i (?:want|would like) to )?(?:use|spend)\s+((?:₦|\$|ngn\s*)?[\d,.]+\s*(?:usdt|usdc|ngn|usd|naira|sol|eth|btc)?)\s+(?:to buy|on|for)\s+([a-z]+)[.!?]?$/i);
  if (funded) {
    const target = coinAliases.find(([aliases])=>new RegExp("^(?:"+aliases+")$","i").test(funded[2]));
    if (target && /[a-z₦$]/i.test(funded[1])) return quoteSpend(vaultId, funded[1], target[2]);
    return reply("Specify a currency and supported asset, for example “Use 10 USDC to buy BTC”.");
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
    if (/\b(?:if|once|unless|when)\b/i.test(message)) return reply("I haven’t prepared a purchase. Specify a price alert or ask for a quote now.");
    if (amountUsd !== null) {
      const intel = await lookupCoinGeckoToken(asset.symbol);
      if (!intel.priceUsd) return reply("I understood that you want to buy " + asset.name + " for $" + amountUsd.toFixed(2) + ". Market pricing is unavailable, so I couldn’t prepare a quote. Try again shortly.");
      return reviewBuy(vaultId, intel, intel.priceUsd, amountUsd);
    }
    return {
      text: "How much would you like to spend to buy " + asset.name + "? Choose Naira or Crypto below.",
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
  ["polygon|pol", "Polygon", "POL"], ["usdc", "USD Coin", "USDC"], ["usdt|tether", "Tether", "USDT"],
  ["jup|jupiter", "Jupiter", "JUP"], ["wif", "dogwifhat", "WIF"], ["pyth", "Pyth", "PYTH"],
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
