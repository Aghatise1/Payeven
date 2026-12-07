import { StrKey } from "@stellar/stellar-sdk";
import type { BobChatReply } from "@payfair/shared";

// Only recognise explicit amounts. Keep decimal strings intact for later review.
function explicitAmount(line: string, asset: "NGN" | "XLM" | "USDC"): string | null {
  const unit = asset === "NGN" ? "(?:₦|NGN|naira)" : asset;
  const digits = "(\\d{1,12}(?:\\.\\d{1,7})?)";
  const normal = line.replace(/(?<=\d),(?=\d{3}\b)/g, "");
  const pattern = new RegExp(
    `(?<![\\w.+-])${unit}\\s*${digits}(?![\\w.,])|(?<![\\w.+-])${digits}\\s*${unit}(?![\\w.])`, "gi"
  );
  const matches = [...normal.matchAll(pattern)];
  const value = matches.length === 1 ? matches[0][1] ?? matches[0][2] : null;
  if (!value || Number(value) <= 0 || (asset === "NGN" && (value.split(".")[1]?.length ?? 0) > 2)) return null;
  return value;
}

export function draftBobRequest(prompt: string): BobChatReply | null {
  if (/\b(?:create|issue|make|open|set up)\b[^\n]{0,80}\b(?:virtual |credit |dedicated )?card\b/i.test(prompt)) {
    const label = prompt.match(/\bcard\s+(?:for|named|called)\s+["“]([^"”\n]{1,60})["”]/i)?.[1] ?? null;
    const budgetNgn = explicitAmount(prompt, "NGN");
    const summary = label && budgetNgn
      ? `Draft virtual card: ${label}, with an NGN ${budgetNgn} budget for review.`
      : 'To complete the draft, use “Create a card for \"Spotify\" with a ₦5,000 budget”.';
    return { text: `${summary} No card was issued.`, actions: [], draft: { kind: "virtual_card", label, budgetNgn } };
  }

  if (!/\b(send|transfer|pay|payout|disburse)\b/i.test(prompt)) return null;

  const wallets = [...prompt.matchAll(/\bG[A-Z2-7]{55}\b/g)]
    .map((match) => match[0]).filter((value) => StrKey.isValidEd25519PublicKey(value));
  const accounts = [...prompt.matchAll(/(?<![\w.,+\-₦])\d{10}(?![\w.,])/g)].map((match) => match[0]);
  const wantsBank = /₦|\b(NGN|naira|bank|account number)\b/i.test(prompt) || accounts.length > 0;
  const wantsStellar = /\b(Stellar|XLM|USDC)\b/i.test(prompt) || wallets.length > 0;
  const rail = wantsBank === wantsStellar ? null : wantsBank ? "ngn_bank" : "stellar";
  const stellarAssets = (["XLM", "USDC"] as const).filter((name) => new RegExp(`\\b${name}\\b`, "i").test(prompt));
  const asset = rail === "ngn_bank" ? "NGN" : rail === "stellar" && stellarAssets.length === 1 ? stellarAssets[0] : null;
  const cadence = /\b(monthly|every month|each month)\b/i.test(prompt) ? "monthly" : "once";
  const destinations = rail === "ngn_bank" ? accounts : rail === "stellar" ? wallets : [];
  const distinct = [...new Set(destinations)];
  const recipients = distinct.map((destination) => {
    const lines = prompt.split(/\r?\n/).filter((line) => line.includes(destination));
    const line = lines[0] ?? "";
    const hasOneDestination = destinations.filter((value) => line.includes(value)).length === 1;
    const amount = asset && lines.length === 1 && hasOneDestination
      ? explicitAmount(line.replace(destination, " "), asset)
      : null;
    return { destination, amount };
  });

  const guidance = rail === "ngn_bank"
    ? "Include the bank name for each recipient so it can be verified."
    : rail === "stellar" ? "Use a valid Stellar public address and specify XLM or USDC."
      : "Choose one rail per draft: NGN bank transfer or Stellar.";
  const rows = recipients.slice(0, 10).map(({ destination, amount }) =>
    `• …${destination.slice(-4)} — ${amount && asset ? `${amount} ${asset}` : "amount needed"}`
  );
  const remaining = recipients.length > rows.length ? `\n+ ${recipients.length - rows.length} more in the draft response.` : "";
  const instructions = "For a batch, put one recipient and one explicit amount with currency on each line.";
  return {
    text: [`${cadence === "monthly" ? "Monthly payout" : "Payout"} draft. No payment was sent or scheduled.`,
      rows.length ? rows.join("\n") + remaining : "", guidance, instructions].filter(Boolean).join("\n"),
    actions: [],
    draft: { kind: "payout", rail, asset, cadence, recipients },
  };
}
