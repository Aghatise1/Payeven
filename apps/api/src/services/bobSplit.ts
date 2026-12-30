import { calculatePercentageStroops, formatStroopsToXlm, parseXlmToStroops } from "./stellarFinanceEngine.js";

export interface SplitPlan {
  total: string;
  shares: Array<{ name: string; percent: string }>;
  reserve: string;
  equal?: boolean;
}

export function parseSplit(message: string): SplitPlan {
  const amounts = [...message.matchAll(/(?:^|\s)(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,7})?\s*xlm\b/gi)];
  const list = message.split(/\b(?:between|among|amongst|across|with|to)\s+|:\s*/i).at(-1)!;
  const invalid = "Give one XLM amount and each person's share, for example “Split 100 XLM between Alex 60% and Jo 40%.”";
  if (amounts.length !== 1 || message.match(/%/g)?.length !== list.match(/%/g)?.length) throw Error(invalid);
  const total = parseXlmToStroops(amounts[0][1] + (amounts[0][2] ?? ""));
  const names = new Set<string>();
  let sum = 0n;
  const shares = list.replace(/[.!?]+$/, "").split(/\s*(?:[,;]\s*(?:and\s+)?|\band\b|&)\s*/i).map(part => {
    const pair = part.match(/^([\p{L}][\p{L} '-]{0,49}?)\s*:?\s+(\d{1,3}(?:\.\d{1,2})?)\s*%$/u);
    if (!pair) throw Error(invalid);
    const name = pair[1].trim().replace(/\s+/g, " ");
    if (names.has(name.toLowerCase())) throw Error("Use each name only once in the split.");
    names.add(name.toLowerCase());
    sum += calculatePercentageStroops(10000n, pair[2]);
    return { name, percent: pair[2] };
  });
  if (sum !== 10000n) throw Error("The shares must add up to 100%. Please repeat the split with corrected percentages.");
  return { total: total.toString(), shares, reserve: "0" };
}

export function calculateSplit(plan: SplitPlan) {
  const total = BigInt(plan.total);
  const reserve = Number(plan.reserve) === 0 ? 0n : calculatePercentageStroops(total, plan.reserve);
  const pool = total - reserve;
  const divisor = plan.equal ? BigInt(plan.shares.length) : 10000n;
  const rows = plan.shares.map(({name, percent}) => {
    const weight = plan.equal ? 1n : calculatePercentageStroops(10000n, percent);
    return { name, percent, amount: pool * weight / divisor, remainder: pool * weight % divisor };
  });
  // Award indivisible stroops by largest fractional share, breaking ties in input order.
  const extras = rows.length === 0 ? 0n : pool - rows.reduce((sum, row) => sum + row.amount, 0n);
  const order = [...rows].sort((a,b) => Number(b.remainder - a.remainder));
  for (let i = 0; i < Number(extras); i++) order[i].amount++;
  const xlm = formatStroopsToXlm;
  const text = [
    "Split of " + xlm(total) + " XLM before fees",
    ...rows.map(r => r.name + ": " + xlm(r.amount) + " XLM (" + (plan.equal ? "equal share" : r.percent + "%") + ")"),
    "Crew total: " + xlm(pool) + " XLM · Reserve: " + xlm(reserve) + " XLM (" + plan.reserve + "%)",
    "Preview only. No funds have been set aside or sent.",
  ].join("\n");
  return { text, rows, pool, reserve };
}

// A reserve-only turn starts a calculation, never a deposit or transaction.
export function startReservePlan(message:string): SplitPlan | null {
  const match = /^I (?:received|got) (\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,7})?\s*XLM[.,;]?\s+(?:and\s+)?(?:reserve|set aside|keep)\s+(\d+(?:\.\d+)?)\s*%[.!]?$/i.exec(message);
  if (!match) return null;
  if (!/^\d{1,2}(?:\.\d{1,2})?$/.test(match[3])) throw Error("Choose a reserve below 100% with at most two decimal places.");
  return {total:parseXlmToStroops(match[1]+(match[2]??"")).toString(),reserve:match[3],shares:[]};
}

export function reviseShares(plan:SplitPlan, message:string): SplitPlan | null {
  const equal = /^(?:split|divide|share) (?:the )?(?:remainder|rest|balance|it) (?:between|among) (.+?) equally[.!]?$/i.exec(message);
  if (equal) {
    const names = equal[1].split(/\s*(?:[,;]\s*(?:and\s+)?|\band\b|&)\s*/i);
    if (names.length < 2 || names.length > 20 || names.some(n=>!/^[\p{L}][\p{L} '-]{0,49}$/u.test(n)) ||
        new Set(names.map(n=>n.toLowerCase())).size!==names.length)
      throw Error("Give 2 to 20 distinct crew names for an equal split.");
    return {...plan, equal:true, shares:names.map(name=>({name,percent:""}))};
  }
  const edit = /^(?:actually[,\s]+)?(?:give|allocate)\s+(.+%)[.!]?$/i.exec(message);
  if (!edit) return null;
  const revised = parseSplit("Split "+formatStroopsToXlm(BigInt(plan.total))+" XLM between "+edit[1]);
  if (plan.shares.length && (plan.shares.length!==revised.shares.length ||
      plan.shares.some(a=>!revised.shares.some(b=>a.name.toLowerCase()===b.name.toLowerCase()))))
    throw Error("Include all the same crew names or start a new split.");
  return {...revised, reserve:plan.reserve};
}
