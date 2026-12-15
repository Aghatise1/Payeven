import type { AgentTask, BobChatReply, DashboardSnapshot } from "@payfair/shared";

type Bill = Pick<AgentTask, "title" | "status" | "schedule" | "totalAmountNgn">;
type Plan = { buffer?: number; balance: number; tasks: Bill[] };

export const scheduled = (bill: Bill) => bill.status === "ACTIVE" && bill.schedule !== "MANUAL";
export const estimate = (bill: Bill) => Math.round(bill.totalAmountNgn * 100) * (bill.schedule === "WEEKLY" ? 4 : 1);
const money = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN" });
const fmt = (kobo: number) => money.format(kobo / 100).replace(/\.00$/, "");
const basis = "Estimate: four weekly payments, one of each monthly or one-off bill. Excludes manual bills and card renewals.";
const billLink = (text: string): BobChatReply => ({ text, actions: [{ kind: "bills", label: "Review bills" }] });

function result(left: number) {
  return left < 0 ? fmt(-left) + " short" : fmt(left) + " left";
}

function calculate(plan: Plan) {
  const bills = plan.tasks.filter(scheduled);
  const cash = Math.round(plan.balance * 100);
  const reserve = bills.reduce((sum, bill) => sum + estimate(bill), 0);
  return { cash, bills, reserve, free: cash - reserve };
}

// All comparisons use the main naira balance. A crypto-funded preview
// never contributes crypto holdings to cash available for scheduled bills.
export function quoteImpact(plan: Plan, debitNgn: number) {
  const { cash, bills, reserve, free: beforeBuffer } = calculate(plan);
  const buffer = plan.buffer ?? 0;
  const free = beforeBuffer - buffer;
  const debit = Math.round(debitNgn * 100);
  if (debit > cash) return "You need " + fmt(debit - cash) + " more for this simulation, before bills.";
  if (!bills.length && !buffer) return "";
  const after = free - debit;
  return "After this simulation and " + fmt(reserve) + " in estimated bills" + (buffer ? " plus your " + fmt(buffer) + " Autopilot buffer" : "") + ": " + result(after) + ". " +
    (free < 0 ? "You were already " + result(free) + " before this purchase. " : after < 0 ? "To cover all bills, keep spending at or below " + fmt(Math.max(0, free)) + ". " : "") + basis;
}

const amount = String.raw`(?:₦|ngn\s*)\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)`;
const spend = new RegExp("^(?:can i (?:afford to )?spend|what if i spend|if i spend|can i afford)\\s+" +
  amount + "(?:\\s+(?:and (?:still )?(?:cover|pay) (?:my |all )?bills|and (?:keep|save) " + amount +
  "(?: aside)?|on [\\p{L} -]{1,40}))?[?.!]*$", "iu");
const limit = new RegExp("^(?:how much can i spend|what(?:'s| is) (?:my )?spending limit)(?: (?:after|before) (?:my )?bills)?(?: (?:and |while )?(?:keeping|keep|saving|save) " + amount + "(?: aside)?)?[?.!]*$", "i");
const skip = /^(?:what if i|what happens if i|how much (?:could|would) i save if i) (?:skip|pause|drop) (?:my )?(.{1,80}?)[?.!]*$/i;
const parse = (s?: string) => Math.round(Number((s || "0").replaceAll(",", "")) * 100);

export function billCheck(question: string, snapshot: DashboardSnapshot): BobChatReply | null {
  const q = question.trim();
  const purchase = q.match(spend);
  const ceiling = q.match(limit);
  const pause = q.match(skip);
  if (!purchase && !ceiling && !pause) {
    if (/^(?:can i (?:afford to )?spend|what if i spend|how much can i spend|if i spend)\b/i.test(q))
      return { text: "Try “Can I spend ₦15,500 and keep ₦5,000 aside?” Use one naira amount for each.", actions: [] };
    return null;
  }
  const { cash, bills, reserve, free } = calculate({ balance: snapshot.vault.mainBalanceNgn, tasks: snapshot.tasks });
  const saved = snapshot.autopilotBufferKobo ?? 0;
  if (pause) {
    const name = pause[1].toLowerCase().replace(/ (?:bill|subscription)$/i, "");
    const matches = bills.filter(b => b.title.toLowerCase().includes(name));
    if (matches.length !== 1) return billLink(matches.length ?
      "More than one scheduled bill matches. Use the full bill name." :
      "I couldn’t match that to an active scheduled bill. Check the name in Bills.");
    const bill = matches[0];
    return billLink("Without " + bill.title + " for this estimate, bills drop by " + fmt(estimate(bill)) +
      ".\nBefore: " + result(free - saved) + ". After: " + result(free - saved + estimate(bill)) + (saved ? " with your "+fmt(saved)+" buffer" : "") +
      ".\nNothing was paused or cancelled. " + basis);
  }
  const debit = parse(purchase?.[1]);
  const requested = ceiling?.[1] ?? purchase?.[2];
  const buffer = requested === undefined ? saved : parse(requested);
  if (!Number.isSafeInteger(debit + buffer) || (purchase && !debit))
    return { text: "Use a positive naira amount with at most two decimal places.", actions: [] };
  const room = free - buffer;
  const after = room - debit;
  const lines = [
    purchase ? "After spending " + fmt(debit) + ": " + result(after) + " after bills" + (buffer ? " and your buffer" : "") + "." :
      room < 0 ? "You’re already " + result(room) + " before any extra spending." : "You could spend up to " + fmt(room) + " based on this estimate.",
    fmt(cash) + " available − " + fmt(reserve) + " estimated bills" + (buffer ? " − " + fmt(buffer) + (requested === undefined ? " Autopilot buffer" : " requested buffer") : "") + ".",
  ];
  if (purchase && after < 0) lines.push(room < 0 ? "Even without this purchase, you’d be " + result(room) + "." :
    "Reduce the purchase to " + fmt(room) + " to stay within the estimate.");
  lines.push(bills.length ? basis : "No active scheduled bills. Card renewals and other expenses are excluded.");
  return billLink(lines.join("\n"));
}
