import {
  evaluatePayoutDraft, formatStroopsToXlm, parseNonNegativeXlmToStroops, parseXlmToStroops,
  validateStellarRecipientAddress,
} from "./stellarFinanceEngine.js";

const amount = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,7})?`;
const address = "G[A-Z2-7]{55}";
export type AddressPayment = { stellarAddress: string; amountXlm: string };

export function parseAddressPayments(message: string) {
  const instruction = message.trim().replace(/[.!]+$/, "");
  const prefix = instruction.match(/^(?:(?:can|could) you )?(?:send|draft|prepare|pay|transfer)\s+/i);
  const hint = "Use public Stellar addresses. Try “Send 5 XLM each to G… and G…” or “Send 5 XLM to G… and 2 XLM to G…”. Include each full address.";
  if (!prefix) throw Error(hint);
  // Remove only a destination label immediately before a public key.
  // Keep the full key and every other word for strict validation below.
  const body = instruction.slice(prefix[0].length).replace(
    /\bto\s+(?:(?:this|that|the)\s+)?(?:stellar\s+)?(?:wallet(?:\s+address)?|address)(?:\s*:\s*|\s+)(?=G[A-Z2-7]{55}\b)/gi,
    "to "
  );
  const each = body.match(new RegExp("^(" + amount + ")\\s*XLM\\s+each\\s+to\\s+", "i"));
  const rows = body.slice(each?.[0].length ?? 0).split(/\s*(?:(?:;|(?<!\d),|,(?!\d))\s*(?:and\s+)?|\band\b|&|\n)\s*/i);
  const item = new RegExp("^(" + amount + ")\\s*XLM\\s+to\\s+(" + address + ")$", "i");
  const reversed = new RegExp("^(" + address + ")\\s*[:=]?\\s+(" + amount + ")\\s*XLM$", "i");
  const recipients = rows.map((row, index) => {
    const forward = row.match(item);
    const back = row.match(reversed);
    const key = each ? row : forward?.[2] ?? back?.[1];
    const value = each?.[1] ?? forward?.[1] ?? back?.[2];
    if (!key || !value) throw Error(hint);
    return {
      stellarAddress: validateStellarRecipientAddress(key),
      amountStroops: parseXlmToStroops(value),
      name: "Recipient " + (index + 1),
    };
  });
  const calc = evaluatePayoutDraft({recipients, spendableStroops: 0n});
  return {
    payments: recipients.map(r => ({stellarAddress: r.stellarAddress, amountXlm: formatStroopsToXlm(r.amountStroops)})),
    summary: formatStroopsToXlm(calc.totalStroops) + " XLM across " + rows.length +
      (rows.length === 1 ? " address" : " addresses") + " before fees.",
  };
}

export function projectCashFlow(message: string): string | null {
  if (/\bprofit(?:able|ability)?\b/i.test(message) && /\b(?:cash|cashflow|liquidity)\b/i.test(message) && !/\d/.test(message)) {
    return "Yes. A project can earn more than it costs while your cash runs short. If the crew is due today and the client pays next week, the unpaid invoice doesn’t cover today’s bill. Compare cash available now with costs due before the next payment.";
  }
  if (!/\b(?:gap|shortfall|short|enough|cover|cash flow|cashflow|left over)\b/i.test(message) || !/\bxlm\b/i.test(message)) return null;
  if (/\b(?:send|transfer|draft|approve|sign)\b/i.test(message)) return null;
  const read = (prefix: string) => {
    const matches = [...message.matchAll(new RegExp("(?:^|\\b)(?:" + prefix + ")\\s+(" + amount + ")\\s*XLM\\b", "gi"))];
    return matches.length === 1 ? parseNonNegativeXlmToStroops(matches[0][1]) : null;
  };
  const available = read("I have|I've got|I currently have|we have|we've got|my balance is|my wallet holds");
  const due = read("crew needs?|team needs?|I owe(?: my crew)?|I need(?: to pay(?: my crew)?)?|we owe|we need|I must pay");
  const incoming = read("client owes (?:me|us)|client will pay(?: me| us)?|I'm owed|I expect");
  if (due === null && incoming === null) return null;
  if (available === null || due === null || (message.match(/\bXLM\b/gi)?.length !== (incoming === null ? 2 : 3)) ||
      /\b(?:USD[CT]?|NGN|BTC|ETH|EUR)\b|[$₦]/i.test(message)) {
    return "How much XLM do you have available now, and how much is due before the client pays? List unpaid invoices separately.";
  }
  const net = available - due;
  const fmt = formatStroopsToXlm;
  const now = net < 0n ? "You’re short " + fmt(-net) + " XLM" : "You can cover it with " + fmt(net) + " XLM left";
  const later = incoming === null ? "" : net + incoming < 0n
    ? " Even after the client pays, you’d still be short " + fmt(-net-incoming) + " XLM."
    : " After the client pays " + fmt(incoming) + " XLM and you cover the crew, you’d have " + fmt(net+incoming) + " XLM left.";
  return now + " before fees. You have " + fmt(available) + " XLM against " + fmt(due) + " XLM due." + later;
}
