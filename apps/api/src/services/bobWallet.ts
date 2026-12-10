import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { BobChatReply, BobWalletDraft } from "@payfair/shared";
import { lookupCoinGeckoToken } from "./coingeckoService.js";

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

export async function bobWalletReply(vaultId: string, message: string, selection?: string): Promise<BobChatReply | null> {
  const reply = (text: string): BobChatReply => ({ text, actions: [] });
  if (selection) {
    const pending = readWalletApproval<{ type: string; contract: string; coinId: string }>(vaultId, selection);
    if (pending?.details.type !== "selection") return reply("That quote expired. Paste the contract again to refresh it.");
    const amount = message.trim().match(/^\$?(\d+(?:\.\d{1,2})?)\s*(?:USD|dollars?)?$/i);
    const amountUsd = Number(amount?.[1]);
    if (!(amountUsd >= 0.01 && amountUsd <= 10_000)) return reply("Enter an amount in USD between $0.01 and $10,000, such as 10.");
    const intel = await lookupCoinGeckoToken(pending.details.contract);
    if (!intel.priceUsd || intel.id !== pending.details.coinId) return reply("CoinGecko couldn’t refresh this quote. Try again shortly.");
    return review(vaultId, { kind: "buy", coin: intel.name, symbol: intel.symbol, network: intel.network,
      contract: /^[a-z0-9-]{2,24}$/i.test(pending.details.contract) ? "" : pending.details.contract, amountUsd, units: amountUsd / intel.priceUsd });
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

  const namedBuy = message.trim().match(/^(?:(?:can|could|would) you (?:help me )?|(?:help me|please) )?buy (?:(?:\$(\d+(?:\.\d{1,2})?)\s+(?:worth\s+)?(?:of\s+)?)?)(bitcoin|btc|ethereum|eth|solana|sol|stellar|xlm|polygon|pol|usdc|bonk)[?.! ]*$/i);
  if (namedBuy) {
    const intel = await lookupCoinGeckoToken(namedBuy[2]);
    if (!intel.priceUsd) return reply("CoinGecko couldn’t load a price for " + intel.name + " right now. Try again shortly.");
    const amountUsd = Number(namedBuy[1]);
    if (amountUsd >= 0.01 && amountUsd <= 10_000) {
      return review(vaultId, { kind: "buy", coin: intel.name, symbol: intel.symbol, network: intel.network,
        contract: "", amountUsd, units: amountUsd / intel.priceUsd });
    }
    return {
      text: intel.name + " (" + intel.symbol + ") · Market data by CoinGecko\nWould you like to buy it?",
      actions: [{ kind: "buy_coin", label: "Buy " + intel.symbol, contract: "",
        token: seal(vaultId, { type: "selection", contract: namedBuy[2], coinId: intel.id }) }],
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
      "USD $" + intel.priceUsd.toLocaleString("en-US", { maximumSignificantDigits: 8 }) + " · Market data by CoinGecko",
      "Would you like to buy it?"].join("\n"),
    actions: [{ kind: "buy_coin", label: "Buy " + intel.symbol, contract,
      token: seal(vaultId, { type: "selection", contract, coinId: intel.id }) }],
  };
}
