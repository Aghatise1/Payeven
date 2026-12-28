import type { BobChatReply, StellarAllowanceDraft } from "@payfair/shared";

/** Recognise explicit Stellar recurring-payment requests before general wallet tools. */
export function stellarAllowanceReply(prompt: string): BobChatReply | null {
  const stellar = /\b(?:stellar|xlm)\b/i.test(prompt);
  const schedule = /\b(?:recurring|allowances?|schedule|scheduled|every|weekly|monthly|repeat|autopilot)\b/i.test(prompt);
  const payment = /\b(?:pay|payment|payments|send|transfer|allowances?|bill)\b/i.test(prompt);
  if (!stellar || !schedule || !payment) return null;
  if (/\b(?:don['’]?t|do not|never|avoid|not)\s+(?:please\s+)?(?:pay|send|transfer|schedule|create|set up|prepare|enable)\b|\b(?:cancel|stop)\b/i.test(prompt)) {
    return { text: "Understood. I haven't prepared a recurring payment.", actions: [] };
  }
  if (/^(?:what|how|why|explain|tell me about)\b/i.test(prompt.trim())) {
    return { text: "Recurring Stellar payments let you set a recipient, amount, interval and spending limit. Your wallet must authorise the allowance, and you can revoke it. This feature uses Stellar Testnet.", actions: [] };
  }
  const draft: StellarAllowanceDraft = {};
  const amount = prompt.match(/\b(\d+(?:\.\d{1,7})?)\s*XLM\b/i);
  if (amount) draft.paymentAmount = amount[1];
  const recipient = prompt.match(/\bG[A-Z2-7]{55}\b/);
  if (recipient) draft.recipient = recipient[0];
  const days = prompt.match(/\bevery\s+(\d{1,3})\s+days?\b/i);
  if (days && Number(days[1]) > 0 && Number(days[1]) <= 365) draft.intervalDays = Number(days[1]);
  else if (/\b(?:weekly|every week)\b/i.test(prompt)) draft.intervalDays = 7;
  else if (/\b(?:monthly|every month)\b/i.test(prompt)) draft.intervalDays = 30;
  else if (/\b(?:daily|every day)\b/i.test(prompt)) draft.intervalDays = 1;
  return {
    text: "Let's set up a Stellar Testnet payment allowance. Review the recipient, exact XLM amount, interval, total budget, expiry and authorised agent. Your wallet must sign the contract creation and funding; Bob can request a payment only within those terms. A monthly suggestion uses a 30-day interval, which you can change.",
    actions: [{ kind: "stellar_allowance", label: "Review Stellar allowance", draft }],
  };
}
