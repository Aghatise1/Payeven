import { StrKey } from "@stellar/stellar-sdk";
import { formatNgn, type BobChatReply, type TaskSchedule } from "@payfair/shared";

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

export function draftBobRequest(prompt: string, availableNgn?: number): BobChatReply | null {
  const message = prompt.trim().replace(/’/g, "'");
  const introduction = /\b(?:what(?:'s| is) your name|who are you|introduce yourself|what can (?:you|u) (?:do|help me with))\b/i;
  if (introduction.test(message)) {
    return {
      text: "I’m Bob, your PayEven assistant. I help you review subscriptions, draft dedicated prepaid cards, and prepare bills and payouts for your review. I can also preview airtime and look up crypto prices. Try “Subscription DNA” to check for overlap, “Autopilot” to plan top-ups or “Emergency mode” to review essentials. Ask for “Bob Memory”, “Financial Time Machine” or “Weekly report” to explore your history and goals.",
      actions: [{ label: "Open Cards", kind: "cards" }, { label: "Open Bills", kind: "bills" }, { label: "Preview airtime", kind: "airtime" }],
    };
  }

  // Named or counted NGN multi-recipient draft (e.g. "Draft ₦10,000 each for three recipients without sending.")
  const ngnMultiDraft = message.match(
    /\b(?:draft|prepare|create)\s+(?:₦|ngn\s*)?([\d,]+(?:\.\d{1,2})?)\s*(?:naira|ngn)?\s+each\s+(?:for|to)\s+(.+)$/i
  );
  if (ngnMultiDraft && (/₦|\b(?:ngn|naira)\b/i.test(message))) {
    const unitAmt = Number(ngnMultiDraft[1].replaceAll(",", ""));
    const targetClause = ngnMultiDraft[2]
      .replace(/\b(?:do not send|don'?t send|without sending)\b.*$/i, "")
      .replace(/[.!?]+$/, "")
      .trim();
    const wordCounts: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
    const countMatch = targetClause.match(/^(\d+|two|three|four|five|six|seven|eight|nine|ten)\s+(?:recipients?|people|collaborators?|team members?)\b/i);
    const names = countMatch
      ? Array.from({ length: Number(countMatch[1]) || wordCounts[countMatch[1].toLowerCase()] || 0 }, (_, i) => `Recipient ${i + 1}`)
      : targetClause.split(/\s*(?:,|\band\b|&)\s*/i).map((s) => s.trim()).filter(Boolean);
    if (Number.isFinite(unitAmt) && unitAmt > 0 && names.length >= 2) {
      const total = Math.round(unitAmt * names.length * 100) / 100;
      const avail = availableNgn ?? 0;
      const shortfall = total > avail ? Math.round((total - avail) * 100) / 100 : 0;
      const balanceLine =
        shortfall > 0
          ? `Available: ${formatNgn(avail)} · Shortfall: ${formatNgn(shortfall)} before fees.`
          : `Available: ${formatNgn(avail)} · Remaining: ${formatNgn(avail - total)} before fees.`;
      return {
        text: [
          `Payout draft (${names.length} recipients · ${formatNgn(unitAmt)} each · total ${formatNgn(total)}). No payment was sent.`,
          balanceLine,
        ].join("\n"),
        actions: [],
        draft: {
          kind: "payout",
          rail: "ngn_bank",
          asset: "NGN",
          cadence: "once",
          recipients: names.map((destination) => ({ destination, amount: String(unitAmt) })),
        },
      };
    }
  }

  const billRequest = /\b(?:schedule|add|set up|draft|create|save|remind)\b/i.test(message)
    && /\b(?:bills?|subscriptions?|plans?|monthly|recurring|weekly|every month|each month|every week)\b/i.test(message);
  if (billRequest && /\b(?:spotify|netflix|apple music|airtel|mtn|dstv|gotv|subscriptions?|mobile data|bills?|wi[ -]?fi|rent|internet|electricity)\b/i.test(message)) {
    const merchant = message.match(/\b(?:spotify|netflix|apple music|airtel\s+home\s+wi[ -]?fi|mobile data)\b/i)?.[0];
    const inlineBeforeBill = message.match(/(?:monthly|weekly|recurring)\s+(?:₦[\d,.]+\s+)?([A-Za-z][A-Za-z0-9\s-]{1,40}?)\s+bill\b/i)?.[1];
    const name = merchant ?? inlineBeforeBill ?? message.match(/\b(?:for|named|called)\s+(.+)$/i)?.[1] ?? "";
    const title = name.split(/\s+(?:on (?:the )?(?:1st|28th|first|twenty-eighth|\d)|every (?:month|week)|each (?:month|week)|with (?:an? |a )?(?:amount|budget)|(?:of |at )?₦)/i)[0]
      .replace(/^["“]|["”?.!]+$/g, "").trim().slice(0, 80);
    const amountNgn = explicitAmount(message, "NGN");
    const first = /\b(?:1st|first|on (?:the )?1)\b/i.test(message);
    const last = /\b(?:28th|twenty-eighth|on (?:the )?28)\b/i.test(message);
    const weekly = /\b(?:weekly|every week|each week)\b/i.test(message);
    const schedule: TaskSchedule | null = weekly ? "WEEKLY" : first === last ? null : first ? "MONTHLY_1ST" : "MONTHLY_28TH";
    const due = schedule === "WEEKLY" ? "weekly" : schedule === "MONTHLY_1ST" ? "on the 1st of each month" : schedule === "MONTHLY_28TH" ? "on the 28th of each month" : null;
    const frequency = due ? " Due " + due + "." : " Choose a due schedule when you review it.";
    return {
      text: "I’ve prepared a bill draft" + (title ? " for " + title : "") + (amountNgn ? " at " + formatNgn(Number(amountNgn)) : "") + "." + frequency + " Add the recipient details and save it in Bills. No payment has been sent.",
      actions: [{ label: "Review bill draft", kind: "review_bill", bill: { title, amountNgn, schedule } }],
    };
  }

  if (/\bairtime\b/i.test(message)) {
    return {
      text: "You can preview an airtime top-up in PayEven. Enter the phone number, network, and amount to see how it works. This preview won’t send real airtime or charge you.",
      actions: [{ label: "Preview airtime", kind: "airtime" }],
    };
  }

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
  if (destinations.length !== distinct.length) {
    return {text:"A recipient appears more than once. Remove the duplicate and review the list before trying again.",actions:[]};
  }
  const each = /\b(?:each|per recipient|per account|per address)\b/i.test(prompt) && asset
    ? explicitAmount(prompt,asset) : null;
  const recipients = distinct.map((destination) => {
    const lines = prompt.split(/\r?\n/).filter((line) => line.includes(destination));
    const line = lines[0] ?? "";
    const hasOneDestination = destinations.filter((value) => line.includes(value)).length === 1;
    const amount = asset && lines.length === 1 && hasOneDestination
      ? explicitAmount(line.replace(destination, " "), asset)
      : null;
    return { destination, amount: amount ?? each };
  });

  const guidance = rail === "ngn_bank"
    ? "Include the bank name for each recipient so it can be verified."
    : rail === "stellar" ? "Use a valid Stellar public address and specify XLM or USDC."
      : "Choose one rail per draft: NGN bank transfer or Stellar.";
  const rows = recipients.slice(0, 10).map(({ destination, amount }) =>
    `• …${destination.slice(-4)} — ${amount && asset ? `${amount} ${asset}` : "amount needed"}`
  );
  const remaining = recipients.length > rows.length ? `\n+ ${recipients.length - rows.length} more in the draft response.` : "";
  const instructions = each && recipients.length ? recipients.length+" recipients · "+each+" "+asset+" each · total "+Number((Number(each)*recipients.length).toFixed(7))+" "+asset : "For a batch, put one recipient and one explicit amount with currency on each line.";
  return {
    text: [`${cadence === "monthly" ? "Monthly payout" : "Payout"} draft. No payment was sent or scheduled.`,
      rows.length ? rows.join("\n") + remaining : "", guidance, instructions].filter(Boolean).join("\n"),
    actions: [],
    draft: { kind: "payout", rail, asset, cadence, recipients },
  };
}
