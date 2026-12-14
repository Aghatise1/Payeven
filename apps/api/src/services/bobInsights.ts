import { z } from "zod";
import type { BobChatReply } from "@payfair/shared";
import type { DatabaseQueries } from "../db/queries.js";
import { readPriorities } from "./bobMoneyTools.js";

const day = 86400000;
const format = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN" });
const money = (n: number) => format.format(n / 100).replace(/\.00$/, "");
const date = (n: number) => new Date(n).toISOString().slice(0, 10);
const label = (start: number, end: number) => date(start) + " – " + date(end - day) + " UTC";
const reply = (text: string): BobChatReply => ({ text, actions: [] });
const amount = z.number().int().safe().positive().max(1e14);
const schema = z.object({
  weekly: amount.optional(),
  monthly: amount.optional(),
  reports: z.boolean().optional(),
  lastReport: z.string().optional(),
});
type Memory = z.infer<typeof schema>;
const guide =
  "Try “Remember my weekly spending limit is ₦25,000” or “Remember my monthly savings goal is ₦10,000”. Say “Show Bob memory” or “Forget my goals” to manage them.";
const memoryHint = "Only these planning settings are saved in Bob Memory. Chat history is separate.";
function overview(m: Memory) {
  return [
    m.weekly ? "Weekly spending limit: " + money(m.weekly) + "." : "",
    m.monthly ? "Monthly savings goal: " + money(m.monthly) + "." : "",
    !m.weekly && !m.monthly ? "No saved goals. " + guide : "",
    "Weekly reports: " + (m.reports ? "on" : "off") + ".",
    memoryHint,
  ]
    .filter(Boolean)
    .join("\n");
}

function weekStart(now: number) {
  const midnight = Math.floor(now / day) * day;
  return midnight - ((new Date(midnight).getUTCDay() + 6) % 7) * day;
}

// Read all entries within the comparison window, independently of the dashboard's 40-row limit.
// Transfers between a card, the main balance and yield are not external spending.
async function activity(db: DatabaseQueries, id: string, start: number, end: number) {
  const rows = await db
    .prepare(
      "SELECT kind, amount_ngn, tag, title, created_at FROM ledger_transactions WHERE vault_id = ? AND status = 'SETTLED' AND kind IN ('VAULT_FUND','CARD_CHARGE','TASK_BATCH_PAYOUT') AND created_at >= ? AND created_at < ? ORDER BY created_at DESC",
    )
    .all(id, new Date(start).toISOString(), new Date(end).toISOString());
  return rows.map((r) => ({
    time: Date.parse(String(r.created_at)),
    deposit: r.kind === "VAULT_FUND",
    kobo: Math.round(Number(r.amount_ngn) * 100),
    category: String(r.tag),
    // Keep counterfactual matching limited to the recorded merchant or task title.
    name:
      r.kind === "CARD_CHARGE"
        ? String(r.title).match(/^Approved (.+) on .+ \(•••• \d{4}\)$/)?.[1]
        : String(r.title).match(/^Executed "(.+)" \(/)?.[1],
  }));
}
type Rows = Awaited<ReturnType<typeof activity>>;
function total(rows: Rows) {
  return rows.reduce((sum, r) => sum + r.kobo, 0);
}
function breakdown(spend: Rows) {
  const groups = new Map<string, number>();
  for (const r of spend) groups.set(r.category, (groups.get(r.category) ?? 0) + r.kobo);
  return [...groups]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([name, n]) => name + " " + money(n))
    .join(" · ");
}
const scope =
  "PayEven records only. Includes settled card charges and bill payouts. Excludes blocked charges, internal transfers and simulated ledger entries.";
async function report(
  db: DatabaseQueries,
  id: string,
  now: number,
  m: Memory,
  balance: number,
  buffer: number,
) {
  const end = weekStart(now);
  const start = end - 7 * day;
  const rows = await activity(db, id, start - 7 * day, end);
  const recent = rows.filter((r) => r.time >= start);
  const spend = recent.filter((r) => !r.deposit);
  const paid = total(spend);
  const old = rows.filter((r) => r.time < start && !r.deposit);
  const delta = paid - total(old);
  const tasks = await db
    .prepare(
      "SELECT title,schedule,total_amount_ngn FROM agent_tasks WHERE vault_id = ? AND status = 'ACTIVE' AND schedule IN ('MONTHLY_1ST','MONTHLY_28TH','WEEKLY') ORDER BY title",
    )
    .all(id);
  const upcoming = tasks.filter(
    (t) =>
      t.schedule === "WEEKLY" ||
      Array.from({ length: 7 }, (_, i) => new Date(end + i * day).getUTCDate()).includes(
        t.schedule === "MONTHLY_1ST" ? 1 : 28,
      ),
  );
  const due = upcoming.reduce((n, r) => n + Math.round(Number(r.total_amount_ngn) * 100), 0);
  const gap = balance - buffer - due;
  return [
    "Weekly Bob Report · " + label(start, end),
    "Top-ups: " + money(total(recent.filter((r) => r.deposit))) + ". Spending: " + money(paid) + ".",
    old.length
      ? delta === 0
        ? "Unchanged from the preceding week."
        : money(Math.abs(delta)) + (delta > 0 ? " more" : " less") + " than the preceding week."
      : "No earlier spending recorded for comparison.",
    breakdown(spend),
    m.weekly
      ? "Weekly limit: " +
        money(m.weekly) +
        ". " +
        money(Math.abs(paid - m.weekly)) +
        (paid > m.weekly ? " over." : " remaining at week end.")
      : "",
    m.monthly
      ? "Monthly savings target: " +
        money(m.monthly) +
        " (about " +
        money(Math.round((m.monthly * 12) / 52)) +
        " per week)."
      : "",
    upcoming.length
      ? "This week’s scheduled estimate: " +
        money(due) +
        " for " +
        upcoming
          .slice(0, 4)
          .map((t) => t.title)
          .join(", ") +
        (upcoming.length > 4 ? " and more" : "") +
        ". Counts each weekly bill once. Check for payments already made."
      : "No weekly or dated monthly bills scheduled this week.",
    upcoming.length
      ? "Against today’s balance after any Autopilot buffer: " +
        money(Math.abs(gap)) +
        (gap < 0 ? " short." : " left.")
      : "",
    scope,
  ]
    .filter(Boolean)
    .join("\n");
}

async function rewind(db: DatabaseQueries, id: string, q: string, now: number) {
  const calendar = /last month/i.test(q);
  const lastWeek = /last week/i.test(q);
  const current = new Date(now);
  const end = calendar
    ? Date.UTC(current.getUTCFullYear(), current.getUTCMonth(), 1)
    : lastWeek
      ? weekStart(now)
      : now;
  const start = calendar
    ? Date.UTC(current.getUTCFullYear(), current.getUTCMonth() - 1, 1)
    : end - (lastWeek ? 7 : 30) * day;
  const before = calendar
    ? Date.UTC(current.getUTCFullYear(), current.getUTCMonth() - 2, 1)
    : start - (end - start);
  const rows = (await activity(db, id, before, end)).filter((r) => !r.deposit);
  const period = rows.filter((r) => r.time >= start);
  const old = rows.filter((r) => r.time < start);
  const currentTotal = total(period);
  const delta = currentTotal - total(old);
  const whatIf = q.match(
    /^what if i (?:hadn't paid for|had not paid for|had skipped|skipped|didn't pay for) (.+?) (?:last month|last week|in the last 30 days)$/i,
  );
  const header = "Financial Time Machine · " + (calendar || lastWeek ? label(start, end) : "past 30 days");
  if (whatIf) {
    const hits = period.filter((r) => r.name?.toLowerCase() === whatIf[1].toLowerCase());
    if (!hits.length)
      return reply(header + "\nNo matching settled charges. Use the exact merchant or bill name. " + scope);
    return reply(
      [
        header,
        "Without " +
          hits.length +
          " payment(s) for " +
          hits[0].name +
          ", recorded spending would have fallen from " +
          money(currentTotal) +
          " to " +
          money(currentTotal - total(hits)) +
          ".",
        "Difference: " + money(total(hits)) + ". Hypothetical only. No payment was reversed.",
        scope,
      ].join("\n"),
    );
  }
  return reply(
    [
      header,
      "Recorded spending: " + money(currentTotal) + " across " + period.length + " payment(s).",
      breakdown(period),
      old.length
        ? "Previous period: " +
          money(total(old)) +
          ". " +
          (delta ? money(Math.abs(delta)) + (delta > 0 ? " more." : " less.") : "No change.")
        : "No earlier spending recorded for comparison.",
      "Try “What if I hadn’t paid for Spotify last month?”",
      scope,
    ]
      .filter(Boolean)
      .join("\n"),
  );
}

const greeting = /^(?:hello|good morning|good evening|hi bob|hey bob)$/i;
const reportQuery =
  /^(?:(?:show|give|send|generate|get)(?: me)? )?(?:my |the )?weekly (?:bob )?(?:report|summary|recap)$/i;
const toggle = /^(enable|disable|turn on|turn off|stop) (?:my )?weekly (?:bob )?reports?$/i;
const timeQuery =
  /^(?:(?:show|open|run)(?: me)? )?(?:my )?(?:financial )?time machine(?: (?:for )?(?:last week|last month|the last 30 days))?$|^(?:where did my money go|how much did i spend|show my spending) (?:last week|last month|in the last 30 days)$|^what if i (?:hadn't paid for|had not paid for|had skipped|skipped|didn't pay for) .{1,80} (?:last month|last week|in the last 30 days)$/i;
const recall =
  /^(?:what do you remember(?: about me)?|show (?:my |bob |bob's )?(?:memory|goals)|(?:bob )?memory|what (?:is|are) my (?:goals|weekly spending limit|monthly savings goal))$/i;
const forget =
  /^(?:forget|clear|delete) (?:my |bob |bob's )?(weekly spending limit|monthly savings goal|goals|memory|everything)$/i;
const limitQuery =
  /^(?:how much (?:more )?can i spend this week|(?:check|show) my weekly (?:budget|spending)|am i (?:over|within) my weekly (?:budget|limit))$/i;
const remember =
  /^remember (?:that )?(?:my )?(weekly spending limit|weekly budget|monthly savings goal|monthly savings target)(?: is| of|:)?\s+(?:₦|ngn\s*)\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)$|^remember (?:that )?i want to save (?:₦|ngn\s*)\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?) (?:a month|monthly|each month)$/i;

export async function personalReply(
  db: DatabaseQueries,
  id: string,
  input: string,
  now = Date.now(),
): Promise<BobChatReply | null> {
  const q = input
    .trim()
    .replace(/’/g, "'")
    .replace(/[!?.]+$/, "")
    .trim();
  if (timeQuery.test(q)) return rewind(db, id, q, now);
  const isGreeting = greeting.test(q);
  const toggleMatch = toggle.exec(q);
  const clear = forget.exec(q);
  const setting = remember.exec(q);
  if ((setting || clear || toggleMatch) && input.includes("?"))
    return reply("No changes made. Send the instruction without a question mark to confirm.");
  if (
    !isGreeting &&
    !toggleMatch &&
    !clear &&
    !setting &&
    !reportQuery.test(q) &&
    !recall.test(q) &&
    !limitQuery.test(q)
  ) {
    if (
      /^(?:remember|forget|clear (?:bob |my )?memory|save my (?:weekly|monthly)|don't remember|do not remember)\b/i.test(q)
    )
      return reply("No change to Bob Memory. " + guide + " Never put PINs or recovery keys in chat.");
    if (/\b(?:weekly (?:bob )?reports?|financial time machine)\b/i.test(q))
      return reply(
        "Try “Weekly report”, “Enable weekly reports”, “Disable weekly reports” or “Time machine last month”.",
      );
    return null;
  }
  return db.transaction(async () => {
    // The weekly greeting marker and settings share the same account lock.
    if (isGreeting || toggleMatch || clear || setting) await db.lockRow("vaults", id);
    const row = await db.prepare("SELECT * FROM vaults WHERE id = ?").get(id);
    if (!row) throw new Error("Account unavailable.");
    const raw = row.bob_memory_json;
    let memory: Memory = {};
    if (raw) {
      try {
        memory = schema.parse(JSON.parse(String(raw)));
      } catch {
        return isGreeting ? null : reply("I couldn’t read your settings. No changes made.");
      }
    }
    const save = async () => {
      await db
        .prepare("UPDATE vaults SET bob_memory_json = ? WHERE id = ?")
        .run(Object.keys(memory).length ? JSON.stringify(memory) : null, id);
    };
    if ((setting || clear || toggleMatch) && raw === undefined)
      return reply("Bob Memory is unavailable. Nothing was saved.");
    if (setting) {
      const n = Math.round(Number((setting[2] ?? setting[3]).replaceAll(",", "")) * 100);
      if (!amount.safeParse(n).success) return reply("Choose a positive naira amount. No settings changed.");
      if (/^weekly/i.test(setting[1] ?? "")) memory.weekly = n;
      else memory.monthly = n;
      await save();
      return reply(
        "Saved for this account. " + overview(memory) + "\nThese are planning targets only. No funds moved.",
      );
    }
    if (clear) {
      const field = clear[1].toLowerCase();
      if (field === "memory" || field === "everything") memory = {};
      else {
        if (field !== "monthly savings goal") delete memory.weekly;
        if (field !== "weekly spending limit") delete memory.monthly;
      }
      await save();
      return reply("Bob Memory updated. " + overview(memory) + "\nAutopilot is managed separately.");
    }
    if (toggleMatch) {
      memory.reports = /^(enable|turn on)$/i.test(toggleMatch[1]);
      if (!memory.reports) delete memory.lastReport;
      await save();
      return reply(
        memory.reports
          ? "Weekly reports enabled. Say hello to Bob for a report once per week, from Monday UTC. In chat only."
          : "Weekly reports are off. You can still ask for one.",
      );
    }
    if (recall.test(q)) return reply(overview(memory));
    const start = weekStart(now);
    if (limitQuery.test(q)) {
      if (!memory.weekly) return reply("No weekly limit set. " + guide);
      const spent = total((await activity(db, id, start, now + 1)).filter((r) => !r.deposit));
      const left = memory.weekly - spent;
      return reply(
        "Since Monday UTC: " +
          money(spent) +
          " spent against " +
          money(memory.weekly) +
          ". " +
          money(Math.abs(left)) +
          (left < 0 ? " over your limit." : " left within your limit.") +
          " This is a target, not your wallet balance. " +
          scope,
      );
    }
    if (isGreeting && (!memory.reports || memory.lastReport === date(start))) return null;
    const summary = await report(
      db,
      id,
      now,
      memory,
      Math.round(Number(row.main_balance_ngn) * 100),
      readPriorities(String(row.bob_autopilot_json ?? ""))?.buffer ?? 0,
    );
    if (memory.reports && memory.lastReport !== date(start)) {
      // Only the automatic greeting consumes the delivery slot.
      if (isGreeting) {
        memory.lastReport = date(start);
        await save();
      }
    }
    return reply((isGreeting ? "Hi! Here’s your weekly check-in.\n" : "") + summary);
  });
}
