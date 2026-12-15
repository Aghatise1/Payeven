import { billCheck, scheduled, estimate } from "./bobBillCheck.js";
import type { BobChatReply, BobWalletDraft, DashboardSnapshot } from "@payfair/shared";
import { draftBobRequest } from "./bobDraft.js";
import { normalizeBobQuestion } from "./bobQuestions.js";

const money = new Intl.NumberFormat("en-NG", { style:"currency", currency:"NGN", maximumFractionDigits:2 });
const ngn = (n: number) => money.format(n).replace(/\.00$/, "");
const amount = /^(?:make (?:it|that) |change (?:it|the amount) to |instead )?((?:₦|ngn\s*)[\d,]+(?:\.\d{1,2})?|\d[\d,]*(?:\.\d{1,2})?\s*(?:naira|ngn))(?: instead)?[.!]?$/i;
const cadence = /^(?:make it |change it to |on |every month on )?(?:the )?(1st|first|28th|twenty-eighth|weekly|every week)(?: of (?:each|every|the) month| instead)?[.!]?$/i;
const rename = /^(?:for|change (?:the name|it) to) ([\p{L}][\p{L}\d &'’-]{1,58})$/iu;
const budgetFollowup = /^(?:and |what about )?(?:what if i (?:add|deposit|top up(?: by)?) |if i add )((?:₦|ngn\s*)[\d,]+(?:\.\d{1,2})?|\d[\d,]*(?:\.\d{1,2})?\s*(?:naira|ngn))\??$/i;
const budget = /\b(?:can i (?:cover|afford|pay)|enough|shortfall|how much (?:will i have left|am i short)|prioriti[sz]e|what should i pay first|will (?:my )?(?:money|balance) (?:cover|last)|budget forecast|money go reach|money fit cover|how much go remain)\b/i;

export function isFollowup(q: string) {
  return q.length <= 140 && [amount,cadence,rename,budgetFollowup].some(re => re.test(q));
}

// Only reconstruct editable fields. Never dispatch stored text as a new command.
export function followup(q: string, previous: string[], snapshot: DashboardSnapshot): BobChatReply | null {
  const extra = q.match(budgetFollowup);
  if (extra) {
    const value = parseNgn(extra[1]);
    return value ? forecast(snapshot, value) : {text:"Which positive naira amount should I use for the estimate?",actions:[]};
  }
  if (!isFollowup(q)) return null;
  const changes = [q];
  for (const raw of previous.slice(0, 6)) {
    const prior = normalizeBobQuestion(raw);
    if (isFollowup(prior)) { changes.push(prior); continue; }
    if (!/^(?:please |pls )?(?:add|create|draft|schedule|set up|save|remind)\b/i.test(prior)) break;
    const action = draftBobRequest(prior)?.actions[0];
    if (action?.kind !== "review_bill") break;
    const bill = {...action.bill};
    for (const change of changes.reverse()) {
      const sum = change.match(amount)?.[1];
      const day = change.match(cadence)?.[1].toLowerCase();
      const name = change.match(rename)?.[1];
      if (sum) {
        const value = parseNgn(sum);
        if (!value) return {text:"Enter a positive amount, for example ₦5,000.", actions:[]};
        bill.amountNgn = String(value);
      } else if (day) {
        bill.schedule = day.includes("week") ? "WEEKLY" : /^(first|1st)$/.test(day) ? "MONTHLY_1ST" : "MONTHLY_28TH";
      } else if (name) bill.title = name;
      else return null;
    }
    const when = bill.schedule === "WEEKLY" ? "weekly" : bill.schedule === "MONTHLY_1ST" ? "monthly on the 1st" : bill.schedule === "MONTHLY_28TH" ? "monthly on the 28th" : "choose a due date";
    return {text:[bill.title || "Bill", bill.amountNgn ? ngn(Number(bill.amountNgn)) : "amount needed", when].join(" · ") + ". Review and save in Bills. No payment sent.",
      actions:[{...action,bill}]};
  }
  return {text:"Which bill would you like to draft? Include the name, amount and due date.",actions:[]};
}

function parseNgn(raw:string) {
  const digits = raw.replace(/₦|ngn|naira|\s/gi,"");
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(digits)) return null;
  const n = Number(digits.replaceAll(",",""));
  return n > 0 && n <= 1e12 ? n : null;
}

function forecast(snapshot:DashboardSnapshot, extra=0):BobChatReply {
  const active = snapshot.tasks.filter(scheduled);
  const cost = (t: typeof active[number]) => estimate(t) / 100;
  const essential = (t: typeof active[number]) => /\b(?:rent|electricity|utility|utilities|school|food|medicine|internet|wi-?fi|water)\b/i.test(t.title+" "+t.tag);
  const total = active.reduce((n,t)=>n+cost(t),0);
  const available = snapshot.vault.mainBalanceNgn + extra;
  const buffer = (snapshot.autopilotBufferKobo ?? 0) / 100;
  const left = Math.round((available-total-buffer)*100)/100;
  const order = [...active].sort((a,b)=>Number(essential(b))-Number(essential(a)));
  const lines = [
    extra ? "If you added " + ngn(extra) + ", you’d have " + ngn(available) + "." : "Available now: " + ngn(available) + ".",
    active.length || buffer ? "Estimated bills: " + ngn(total) + (buffer ? ". Autopilot buffer: "+ngn(buffer) : "") + ". " + (left < 0 ? "Shortfall: "+ngn(-left) : "Left over: "+ngn(left)) + "." : "No active scheduled bills.",
    ...order.slice(0,5).map(t => "• "+t.title+" — "+ngn(cost(t))),
    active.length > 5 ? "Plus "+(active.length-5)+" more." : "",
    active.length ? "Estimate counts four weekly payments and one of each monthly or one-off bill. Excludes manual bills and card renewals." : "",
    left < 0 && order.some(essential) ? "Consider covering essentials first, starting with "+order[0].title+". No funds moved." : ""
  ];
  return {text:lines.filter(Boolean).join("\n"),actions:[{kind:"bills",label:"Review bills"}]};
}

export function planningReply(q:string,s:DashboardSnapshot):BobChatReply|null {
  const impact = billCheck(q, s);
  if (impact) return impact;
  if (budgetFollowup.test(q)) return followup(q, [], s);
  const asset = q.match(/\b(btc|bitcoin|ethereum|eth|solana|sol|usdc|usdt|xlm|stellar|bonk|pol|sui|jup|ton|wif|pyth)\b/i)?.[1].toUpperCase();
  const aliases: Record<string,string> = { BITCOIN:"BTC", ETHEREUM:"ETH", SOLANA:"SOL", STELLAR:"XLM" };
  const symbol = asset && (aliases[asset] ?? asset);
  if (/^(?:show (?:me )?(?:my )?|check (?:my )?|what(?:'s| is) my |my )?(?:(?:simulated|crypto|wallet) )+(?:balance|holdings|assets|portfolio|tokens)\b/i.test(q)
    || (symbol && /^(?:how much .*do i (?:have|own)|(?:what(?:'s| is)|show|check) my \w+ balance)/i.test(q))) {
    const holdings = (s.simulatedAssets ?? []).filter(a=>!symbol || a.symbol === symbol);
    return {text:holdings.length ? "Simulated holdings:\n"+holdings.map(a=>a.units.toLocaleString("en-US",{maximumSignificantDigits:10})+" "+a.symbol+(a.contract?" · …"+a.contract.slice(-6):"")).join("\n")
      : "No "+(symbol ? symbol+" " : "")+"holdings in your simulated wallet.",actions:[]};
  }
  if (/^(?:(?:show|check|list|review) (?:me )?(?:my )?|my )?(?:(?:crypto|wallet|trade|purchase|simulated) (?:transaction )?history|recent purchases|last purchase|did i (?:buy|send)|what did i (?:buy|send))\b/i.test(q)) {
    const rows = (s.simulatedHistory ?? []).filter(tx=>tx.kind==="BOB_WALLET_SIMULATION" && tx.status==="SIMULATED")
      .map(tx=>({date:tx.createdAt.slice(0,10),draft:tx.metadata as BobWalletDraft|undefined, debit:tx.amountNgn}))
      .filter(({draft})=>draft && (draft.kind==="send" || draft.kind==="buy") &&
        (!symbol || (draft.kind==="buy" && draft.symbol===symbol)) &&
        (!/\bbuy\b/i.test(q) || draft.kind==="buy") && (!/\bsend\b/i.test(q) || draft.kind==="send"));
    const lines = rows.slice(0,5).map(({date,draft:d,debit})=>date+" · "+(d?.kind==="buy"
      ? "Bought "+d.units.toPrecision(7)+" "+d.symbol+" with "+(d.funding ? d.funding.units+" "+d.funding.symbol : ngn(debit))
      : "Sent "+ngn(debit)));
    return {text:lines.length ? "Recent simulations:\n"+lines.join("\n") : "I found no matching entry in your recent simulations. Check Wallet before retrying.",actions:[]};
  }
  if (budget.test(q) && !/\d|₦|\$|\b(?:buy|sell|bitcoin|btc|crypto|airtime)\b/i.test(q)) return forecast(s);
  if (/\b(?:how much (?:i get|dey|remain)|wetin (?:be )?my balance|check my balance|show my balance)\b/i.test(q))
    return {text:"You have "+ngn(s.vault.mainBalanceNgn)+" available for bills and cards.",actions:[]};
  if (/\b(?:unused|idle|wasting|waste|don't use|stop paying|haven't used)\b/i.test(q) && /\b(?:subscriptions?|plans?|cards?)\b/i.test(q)) {
    const idle = s.cards.filter(c=>c.status!=="FROZEN" && c.activity.daysInactive >= c.inactivityThresholdDays);
    return {text:idle.length ? ["These cards have reached their inactivity limits:",...idle.slice(0,10).map(c=>c.label+" · "+c.activity.daysInactive+" days idle · "+ngn(c.monthlyBudgetNgn)+" monthly budget"),"Check each subscription before cancelling. Budgets are not confirmed savings."].join("\n") : "No active cards have reached their inactivity limits.",actions:[{kind:"cards",label:"Review cards"}]};
  }
  return null;
}
