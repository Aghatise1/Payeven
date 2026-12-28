import { calculatePercentageStroops, formatStroopsToXlm, parseXlmToStroops } from "./stellarFinanceEngine.js";

export interface SplitPlan {
  total: string;
  shares: Array<{ name: string; percent: string }>;
  reserve: string;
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
  const rows = plan.shares.map(({name, percent}) => {
    const weight = calculatePercentageStroops(10000n, percent);
    return { name, percent, amount: pool * weight / 10000n, remainder: pool * weight % 10000n };
  });
  // Award indivisible stroops by largest fractional share, breaking ties in input order.
  const extras = pool - rows.reduce((sum, row) => sum + row.amount, 0n);
  const order = [...rows].sort((a,b) => Number(b.remainder - a.remainder));
  for (let i = 0; i < Number(extras); i++) order[i].amount++;
  const xlm = formatStroopsToXlm;
  const text = [
    "Split of " + xlm(total) + " XLM before fees",
    ...rows.map(r => r.name + ": " + xlm(r.amount) + " XLM (" + r.percent + "%)"),
    "Crew total: " + xlm(pool) + " XLM · Reserve: " + xlm(reserve) + " XLM (" + plan.reserve + "%)",
    "Preview only. No funds have been set aside or sent.",
  ].join("\n");
  return { text, rows, pool, reserve };
}
